import * as THREE from 'three';
let softClayInstalled = false;
function installSoftClayDiffuse(): void {
  if (softClayInstalled) return;
  softClayInstalled = true;
  const key = 'vec3 irradiance = dotNL * directLight.color;';
  const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
  if (chunk.includes(key)) {
    THREE.ShaderChunk.lights_physical_pars_fragment = chunk.replace(
      key,
      /* glsl */ `float softNL = mix( dotNL, pow( max( dotNL, 0.0 ), 0.76 ), 0.34 );
	float termBand = smoothstep( 0.0, 0.18, dotNL ) * ( 1.0 - smoothstep( 0.18, 0.52, dotNL ) );
	vec3 irradiance = softNL * directLight.color * mix( vec3( 1.0 ), vec3( 1.07, 1.02, 0.96 ), termBand );`,
    );
  }
  // Airy ACNH sunlit cast shadows: keep grounded 3D shadow silhouette while preventing pitch-dark muddy shadow blobs
  // across milk-white porcelain trays, cream cooler lids & wood!
  const shadowKey =
    'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
  const beginChunk = THREE.ShaderChunk.lights_fragment_begin;
  if (beginChunk.includes(shadowKey)) {
    THREE.ShaderChunk.lights_fragment_begin = beginChunk.replace(
      shadowKey,
      'directLight.color *= ( directLight.visible && receiveShadow ) ? mix( 0.105, 1.0, getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) ) : 1.0;',
    );
  }
}

export function enhanceSoftFoodPbr(
  mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  rimIntensity = 0.08,
  skyShadow = 0.10,
): void {
  mat.userData.softRim = rimIntensity;
  mat.userData.softShadow = skyShadow * 10;
  mat.customProgramCacheKey = () => 'acnh_soft_pbr_v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSoftRim = { value: mat.userData.softRim };
    shader.uniforms.uSoftShadow = { value: mat.userData.softShadow };
    shader.fragmentShader =
      'uniform float uSoftRim;\nuniform float uSoftShadow;\n' +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        /* glsl */ `
      {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(vViewPosition);
        float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        float lum = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float shadowMask = 1.0 - smoothstep(0.06, 0.44, lum);
        vec3 cleanShade = mix(vec3(1.0), vec3(0.98, 1.015, 1.07), shadowMask * clamp(uSoftShadow * 0.60, 0.0, 0.65));
        vec3 velvetRim = vec3(1.0, 0.99, 0.97) * fres * uSoftRim * (0.45 + 0.55 * lum);
        gl_FragColor.rgb = gl_FragColor.rgb * cleanShade + velvetRim;
      }
      #include <dithering_fragment>
      `,
      );
  };
}
export function makeAcnhMat(
  params: THREE.MeshStandardMaterialParameters,
  rim = 0.08,
  skyShadow = 0.09,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    metalness: 0.0,
    envMapIntensity: 0.34,
    ...params,
  });
  enhanceSoftFoodPbr(mat, rim, skyShadow);
  return mat;
}
installSoftClayDiffuse();
