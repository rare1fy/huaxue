import * as THREE from 'three';
import {
  ANIMAL_MODELS as FRIENDS,
  CAFE_GUEST_IDS,
  type AnimalModelId as FriendId,
  type GuestAnimalId,
  type PackedAnimalAsset,
} from './assets/animalModelsData';
import { penguin } from './assets/penguin'
type AnimalModelId = FriendId | 'penguin'
const ANIMAL_MODELS = {...FRIENDS, penguin}
import { makeCanvas, createImage, platform } from './platform';
import { makeAcnhMat } from './clay';
import { decodeBase64, inflateRaw } from './tinyInflate';

export { CAFE_GUEST_IDS, type AnimalModelId, type GuestAnimalId };

export interface BoneRigEntry {
  bone: THREE.Bone;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  worldRestQuat: THREE.Quaternion;
  worldRestQuatInv: THREE.Quaternion;
}

export interface RiggedAnimalInstance {
  readonly id: AnimalModelId;
  readonly root: THREE.Group;
  readonly mesh: THREE.SkinnedMesh;
  readonly skeleton: THREE.Skeleton;
  readonly bones: Map<string, BoneRigEntry>;
  resetPose(): void;
  rotWorld(name: string, rx: number, ry: number, rz: number): void;
  offsetPos(name: string, dx: number, dy: number, dz: number): void;
  setBoneScale(name: string, sx: number, sy: number, sz: number): void;
}

// ── Compact Geometry + Texture Decoder & Shared GPU Cache ───────────────────

const geoCache = new Map<AnimalModelId, THREE.BufferGeometry>();
const matCache = new Map<AnimalModelId, THREE.MeshStandardMaterial>();
let sharedCrabShadowTex: THREE.CanvasTexture | null = null;

function readVarint(buf: Uint8Array, cursor: { p: number }): number {
  let result = 0;
  let shift = 0;
  for (;;) {
    const b = buf[cursor.p++];
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
  }
  return result >>> 0;
}

function unzigzag(u: number): number {
  return (u >>> 1) ^ -(u & 1);
}

/** Decodes a packed animal asset into a seam-free smooth THREE.BufferGeometry with skinIndex & skinWeight. */
export function decodePackedAnimalGeometry(asset: PackedAnimalAsset | typeof penguin): THREE.BufferGeometry {
  const vc = asset.vc;
  const tc = asset.tc;
  const raw = inflateRaw(decodeBase64(asset.geo), vc * 14 + tc * 6);
  const cur = { p: 0 };

  const qx = new Int32Array(vc);
  const qy = new Int32Array(vc);
  const qz = new Int32Array(vc);
  const qu = new Int32Array(vc);
  const qv = new Int32Array(vc);

  const readDeltaChannel = (dst: Int32Array) => {
    let acc = 0;
    for (let i = 0; i < vc; i++) {
      acc += unzigzag(readVarint(raw, cur));
      dst[i] = acc;
    }
  };
  readDeltaChannel(qx);
  readDeltaChannel(qy);
  readDeltaChannel(qz);
  readDeltaChannel(qu);
  readDeltaChannel(qv);

  const j0Off = cur.p;
  const j1Off = j0Off + vc;
  const j2Off = j1Off + vc;
  const j3Off = j2Off + vc;
  const w0Off = j3Off + vc;
  const w1Off = w0Off + vc;
  const w2Off = w1Off + vc;
  cur.p = w2Off + vc;

  const idxCount = tc * 3;
  const indices = new Uint16Array(idxCount);
  let iAcc = 0;
  for (let i = 0; i < idxCount; i++) {
    iAcc += unzigzag(readVarint(raw, cur));
    indices[i] = iAcc;
  }

  const pos = new Float32Array(vc * 3);
  const uv = new Float32Array(vc * 2);
  const skinIndex = new Uint16Array(vc * 4);
  const skinWeight = new Float32Array(vc * 4);

  const [minX, minY, minZ] = asset.min;
  const [spX, spY, spZ] = asset.span;
  const invP = 1 / 2047;
  const invU = 1 / 1023;
  const invW = 1 / 255;

  // Quantized integer spatial key (exact safe integer < 2^53) for UV-seam-free smooth normal welding!
  const weldKeys = new Float64Array(vc);

  for (let i = 0; i < vc; i++) {
    const xi = qx[i];
    const yi = qy[i];
    const zi = qz[i];
    pos[i * 3] = minX + xi * invP * spX;
    pos[i * 3 + 1] = minY + yi * invP * spY;
    pos[i * 3 + 2] = minZ + zi * invP * spZ;
    weldKeys[i] = xi * 4194304 + yi * 2048 + zi;

    uv[i * 2] = qu[i] * invU;
    uv[i * 2 + 1] = qv[i] * invU;

    const rw0 = raw[w0Off + i];
    const rw1 = raw[w1Off + i];
    const rw2 = raw[w2Off + i];
    const rw3 = Math.max(0, 255 - rw0 - rw1 - rw2);
    skinIndex[i * 4] = raw[j0Off + i];
    skinIndex[i * 4 + 1] = raw[j1Off + i];
    skinIndex[i * 4 + 2] = raw[j2Off + i];
    skinIndex[i * 4 + 3] = raw[j3Off + i];
    skinWeight[i * 4] = rw0 * invW;
    skinWeight[i * 4 + 1] = rw1 * invW;
    skinWeight[i * 4 + 2] = rw2 * invW;
    skinWeight[i * 4 + 3] = rw3 * invW;
  }

  // Reconstruct welded area-weighted smooth normals so UV seams NEVER show shading creases!
  const weldMap = new Map<number, number>();
  const vertToWeld = new Int32Array(vc);
  let weldCount = 0;
  for (let i = 0; i < vc; i++) {
    const k = weldKeys[i];
    let wi = weldMap.get(k);
    if (wi === undefined) {
      wi = weldCount++;
      weldMap.set(k, wi);
    }
    vertToWeld[i] = wi;
  }

  const weldNrm = new Float32Array(weldCount * 3);
  for (let t = 0; t < idxCount; t += 3) {
    const a = indices[t];
    const b = indices[t + 1];
    const c = indices[t + 2];
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const abx = pos[b * 3] - ax, aby = pos[b * 3 + 1] - ay, abz = pos[b * 3 + 2] - az;
    const acx = pos[c * 3] - ax, acy = pos[c * 3 + 1] - ay, acz = pos[c * 3 + 2] - az;
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const wa = vertToWeld[a] * 3;
    const wb = vertToWeld[b] * 3;
    const wc = vertToWeld[c] * 3;
    weldNrm[wa] += nx; weldNrm[wa + 1] += ny; weldNrm[wa + 2] += nz;
    weldNrm[wb] += nx; weldNrm[wb + 1] += ny; weldNrm[wb + 2] += nz;
    weldNrm[wc] += nx; weldNrm[wc + 1] += ny; weldNrm[wc + 2] += nz;
  }

  const normals = new Float32Array(vc * 3);
  for (let i = 0; i < vc; i++) {
    const wi = vertToWeld[i] * 3;
    let nx = weldNrm[wi];
    let ny = weldNrm[wi + 1];
    let nz = weldNrm[wi + 2];
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-8) {
      nx /= len;
      ny /= len;
      nz /= len;
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }
    normals[i * 3] = nx;
    normals[i * 3 + 1] = ny;
    normals[i * 3 + 2] = nz;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

// Byte albedo has only 256 possible inputs per channel. Share tone
// curves across every animal instead of running 3 powers per texel.
const redLift = Float32Array.from({length:256},(_,n)=>Math.pow(n/255,.92)*1.035)
const greenLift = Float32Array.from({length:256},(_,n)=>Math.pow(n/255,.93)*1.025)
const blueLift = Float32Array.from({length:256},(_,n)=>Math.pow(n/255,.92)*1.025)
const loaded = new Map<AnimalModelId, Promise<boolean>>()
export async function animalReady(id:AnimalModelId) {
  getSharedAnimalMaterial(id)
  if (!await loaded.get(id)) throw new Error('角色贴图加载失败 '+id)
}
function getSharedAnimalMaterial(id: AnimalModelId): THREE.MeshStandardMaterial {
  let mat = matCache.get(id);
  if (mat) return mat;

  const asset = ANIMAL_MODELS[id];
  const tex = new THREE.Texture();
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = !platform.wx;
  tex.minFilter = platform.wx ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;

  {
    const img = createImage();
    let notify!: (ok:boolean)=>void
    loaded.set(id,new Promise(resolve=>{notify=resolve}))
    img.onerror=()=>notify(false)
    img.onload = () => {
      notify(true)
      // Runtime anti-mud albedo purifier (0 KB bundle overhead): lifts Hunyuan3D's baked dark crevices
      // and neutralizes dull grey-green casts (especially white fur on Bunny/Puppy/Cat) into spotless ACNH plush!
      try {
        const w = img.naturalWidth || img.width || 384;
        const h = img.naturalHeight || img.height || 384;
        const cv = makeCanvas(w, h);
        const ctx = cv.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const idata = ctx.getImageData(0, 0, w, h);
          const d = idata.data;
          const isWhiteFur = id === 'bunny' || id === 'puppy' || id === 'cat';
          for (let i = 0; i < d.length; i += 4) {
            let r = d[i] / 255;
            let g = d[i + 1] / 255;
            let b = d[i + 2] / 255;
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            // Preserve crisp dark eyes/mouth/nose & rich warm fur tones while cleaning dull grey-green casts!
            if (lum > 0.18) {
              const mask = Math.min(1, (lum - 0.18) / 0.26);
              const rLift = redLift[d[i]];
              const gLift = greenLift[d[i+1]];
              const bLift = blueLift[d[i+2]];
              r = r + (rLift - r) * mask;
              g = g + (gLift - g) * mask;
              b = b + (bLift - b) * mask;
              // Neutralize greenish-grey cast on Bunny's & Puppy's low-saturation cream-white fur
              if (isWhiteFur) {
                const mx = Math.max(r, g, b);
                const mn = Math.min(r, g, b);
                const sat = mx > 0.001 ? (mx - mn) / mx : 0;
                if (sat < 0.18 && lum > 0.52) {
                  const wClean = (1 - sat / 0.18) * mask;
                  const targetW = Math.min(0.975, Math.max(r, g, b) * 1.06);
                  r = r + (targetW * 1.00 - r) * wClean * 0.65;
                  g = g + (targetW * 0.992 - g) * wClean * 0.65;
                  b = b + (targetW * 0.976 - b) * wClean * 0.65;
                }
              }
              // Gentle clean chroma vibrancy so caramel bear, tangerine fox & striped shirts stay rich & crisp!
              const l2 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
              const satMul = 1.0 + 0.10 * mask;
              r = l2 + (r - l2) * satMul;
              g = l2 + (g - l2) * satMul;
              b = l2 + (b - l2) * satMul;
              if (id === 'crab') {
                // Recover coral shell colour from the baked brown shading, leaving the bib and eyes alone.
                const shell = THREE.MathUtils.smoothstep(r - g, 0.14, 0.34) * mask;
                r += (1 - r) * 0.62 * shell;
                g *= 1 - 0.18 * shell;
                b *= 1 - 0.07 * shell;
              }
            }
            d[i] = Math.max(0, Math.min(255, Math.round(r * 255)));
            d[i + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
            d[i + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
          }
          ctx.putImageData(idata, 0, 0);
          tex.image = cv;
          tex.needsUpdate = true;
          return;
        }
      } catch {
        // Fallback to raw image if offscreen 2D readback is unavailable
      }
      tex.image = img;
      tex.needsUpdate = true;
    };
    img.src = asset.tex;
  }

  // Spotless sunlit ACNH matte-plush clay shading with balanced self-bounce so chibi faces & chests
  // look rich, crisp, warm, and huggable under every weather mood (ZERO mud, ZERO milky washout!).
  mat = makeAcnhMat(
    {
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color(0xfffaf4),
      emissiveIntensity: id === 'crab' ? 0.10 : 0.085,
      roughness: id === 'crab' ? 0.29 : 0.70,
      metalness: 0.0,
      envMapIntensity: id === 'crab' ? 0.28 : 0.36,
    },
    0.08,
    id === 'crab' ? 0.01 : 0.06,
  );
  if (id === 'crab') {
    // The beach sun backlights the crab. Bounce a fraction of its weather-blended
    // light onto the face and claws without relighting the entire beach.
    const compile = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey();
    mat.customProgramCacheKey = () => key + '_shell';
    mat.onBeforeCompile = (shader, renderer) => {
      compile.call(mat, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_begin>',
        /* glsl */ `#include <lights_fragment_begin>
        #if NUM_DIR_LIGHTS > 0
          IncidentLight bounce;
          bounce.visible = true;
          bounce.direction = normalize(vec3(-0.68, 0.42, 0.9));
          bounce.color = directionalLights[0].color * vec3(0.73, 0.68, 0.60);
          RE_Direct(bounce, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
        #endif`,
      );
    };
  }
  matCache.set(id, mat);
  return mat;
}

function getSharedAnimalGeometry(id: AnimalModelId): THREE.BufferGeometry {
  let geo = geoCache.get(id);
  if (!geo) {
    geo = decodePackedAnimalGeometry(ANIMAL_MODELS[id]);
    geoCache.set(id, geo);
  }
  return geo;
}

const tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const tmpWorldQ = new THREE.Quaternion();
const tmpConjQ = new THREE.Quaternion();

/** Bind-pose mesh for small portraits. Geometry and material belong to the actor cache. */
export function guestPortrait(id: GuestAnimalId) {
  return new THREE.Mesh(getSharedAnimalGeometry(id), getSharedAnimalMaterial(id));
}

/** Instantiates a fresh independently-animatable THREE.SkinnedMesh + Bone hierarchy for an animal. */
export function createRiggedAnimal(id: AnimalModelId): RiggedAnimalInstance {
  const asset = ANIMAL_MODELS[id];
  const geo = getSharedAnimalGeometry(id);
  const mat = getSharedAnimalMaterial(id);

  const root = new THREE.Group();
  root.name = `animal_${id}`;

  const boneList: THREE.Bone[] = [];
  for (let i = 0; i < asset.bones.length; i++) {
    const bd = asset.bones[i];
    const b = new THREE.Bone();
    b.name = bd.n;
    b.position.set(bd.t[0], bd.t[1], bd.t[2]);
    b.quaternion.set(bd.r[0], bd.r[1], bd.r[2], bd.r[3]);
    boneList.push(b);
  }

  for (let i = 0; i < asset.bones.length; i++) {
    const pIdx = asset.bones[i].p;
    if (pIdx >= 0 && pIdx < boneList.length) {
      boneList[pIdx].add(boneList[i]);
    } else {
      root.add(boneList[i]);
    }
  }

  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.castShadow = true;
  // Keep the chin and folded arms grounded. The albedo bounce above protects the face.
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  root.add(mesh);

  // Bind skeleton at identity root transform so boneInverses & rest world quaternions match glTF 1:1!
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(boneList);
  skeleton.calculateInverses();
  mesh.bind(skeleton);

  const bones = new Map<string, BoneRigEntry>();
  for (let i = 0; i < boneList.length; i++) {
    const b = boneList[i];
    const wq = new THREE.Quaternion();
    b.getWorldQuaternion(wq);
    bones.set(b.name, {
      bone: b,
      restPos: b.position.clone(),
      restQuat: b.quaternion.clone(),
      worldRestQuat: wq,
      worldRestQuatInv: wq.clone().invert(),
    });
  }

  const resetPose = () => {
    for (const entry of bones.values()) {
      entry.bone.position.copy(entry.restPos);
      entry.bone.quaternion.copy(entry.restQuat);
      entry.bone.scale.set(1, 1, 1);
    }
  };

  const rotWorld = (name: string, rx: number, ry: number, rz: number) => {
    const entry = bones.get(name);
    if (!entry) return;
    tmpWorldQ.setFromEuler(tmpEuler.set(rx, ry, rz, 'XYZ'));
    tmpConjQ.copy(entry.worldRestQuatInv).multiply(tmpWorldQ).multiply(entry.worldRestQuat);
    entry.bone.quaternion.copy(entry.restQuat).multiply(tmpConjQ);
  };

  const offsetPos = (name: string, dx: number, dy: number, dz: number) => {
    const entry = bones.get(name);
    if (!entry) return;
    entry.bone.position.set(entry.restPos.x + dx, entry.restPos.y + dy, entry.restPos.z + dz);
  };

  const setBoneScale = (name: string, sx: number, sy: number, sz: number) => {
    const entry = bones.get(name);
    if (!entry) return;
    entry.bone.scale.set(sx, sy, sz);
  };

  return { id, root, mesh, skeleton, bones, resetPose, rotWorld, offsetPos, setBoneScale };
}
