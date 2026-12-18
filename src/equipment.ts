import type { Sculpt } from './worldSculpt';

const sides = [-1, 1] as const;
const cream = 0xfff6df, copper = 0xd27b40, brass = 0xffbf39, gleam = 0xffe989;
const ink = 0x254368, steel = 0x567894, aqua = 0x37dcdb;

/** Local coordinates before Stage applies the sled scale. The physical
 * exhaust sockets and the animated flames use these same attachment points. */
export const motors = [
  { x: .305, y: .18, z: .716, r: .082, body: 0,    coat: copper, lip: brass, fire: 0xff7229, tip: 0xff480f },
  { x: .478, y: .283,z: .735, r: .107, body: .34, coat: copper, lip: cream, fire: 0xff9121, tip: 0xff4119 },
  { x: .502, y: .334,z: .766, r: .132, body: .58, coat: 0xef5140,lip: brass, fire: 0xff7654, tip: 0xed335b },
  { x: .525, y: .372,z: .792, r: .141, body: .73, coat: 0x138cbe,lip: aqua,  fire: 0x15cfff, tip: 0x2874fc },
  { x: .528, y: .407,z: .813, r: .153, body: .85, coat: 0x474498,lip: brass, fire: 0x43e9ff, tip: 0x9852ff },
] as const;

export const slings = [
  { post: 0xc96431, collar: 0x215788, rubber: 0xf9432c, thread: 0xffbb42, cap: 0xff492f },
  { post: 0x93411e, collar: 0xc76b2c, rubber: 0xff7c23, thread: cream, cap: 0x2b76ac },
  { post: 0x117c88, collar: 0x174779, rubber: 0x0ed0ce, thread: 0xffdb71, cap: 0xf15336 },
  { post: 0xc74254, collar: 0x982941, rubber: 0xf5366e, thread: gleam, cap: 0xffbd1d },
  { post: 0x393e93, collar: 0x212858, rubber: 0x4b56d6, thread: 0xffd43d, cap: aqua },
] as const;

/** Raised side guards, wraparound bow fairing and stamped metal details.
 * The rider sits within the original 0.8 m wide deck. Nothing crosses it. */
export function fitGuard(g: Sculpt, tier: number, paint: number, accent: number) {
  if (!tier) return;
  const metal = tier === 1 ? copper : tier === 2 ? 0xda8544 : brass;
  const edge = tier === 1 ? 0xffb269 : tier === 2 ? cream : gleam;
  const badge = tier === 4 ? 0x164787 : paint;
  for (const side of sides) {
    // Each rail ends in a folded metal cheek with a bright button.
    g.pad(.486*side, .251, .05, .046, .059, .568, metal, .29, 8);
    g.pad(.476*side, .328, .511, .079, .105, .199, badge, .39, 10, 0, -.31);
    g.pad(.551*side, .329, .526, .028, .054, .054, edge, .93, 8);
    if (tier >= 2) {
      g.pad(.466*side, .321, -.139, .057, .037, .416, edge, .46, 8);
      g.pad(.506*side, .272, -.452, .044, .096, .066, ink, .35, 8, 0, .31);
    }
    if (tier >= 3) {
      // Swept tips are visible from the garage and behind the pilot.
      g.pad(.521*side, .41, .391, .058, .169, .181, metal, .48, 10, -.24*side, .59);
      g.pad(.575*side, .429, .401, .03, .112, .134, tier===4?aqua:accent, .53, 8, -.24*side, .59);
      if (tier===4) g.pad(.496*side, .516, .288, .047, .144, .103, cream, .58, 8, -.37*side, .78);
    }
  }
  // Brass kick plate: fold the corners back around the runner ends.
  const high = .292 + tier*.043;
  const mid = (.168+high)*.5;
  g.loft(0, 0, .758, [
    [.146,0,copper],[.164,.399,metal],[.187,.468,edge],[.208,.476,metal],
    [high-.054,.489,badge],[high-.037,.493,badge],[high-.015,.491,edge],[high,.448,metal],[high,0,metal],
  ], 16, .31, .174, (p) => {
    const corner = p[0]*p[0];
    p[2] -= corner*.49;
    p[1] += corner*.106;
  });
  for (const side of sides) {
    g.pad(.273*side,mid,.799,.041,.039,.026,edge,1,8);
    if (tier>=2) g.pad(.179*side,mid,.834,.079,.023,.015,cream,.39,8,side*.42);
  }
  if (tier>=2) {
    g.pad(0,mid,.832,.119,.117,.041,tier===4?ink:metal,.94,12);
    g.star(0,mid,.878,.096,tier===4?aqua:cream);
  }
  // The chase view sees the heel plate, too.
  g.pad(0,.199,-.681,.36,.066,.031,metal,.37,10);
  if (tier>=2) g.pad(0,.205,-.711,.237,.038,.018,badge,.34,8);
  if (tier>=3) g.star(0,.206,-.735,.072,edge);
  if (tier===4) {
    for (const side of sides) g.star(.132*side,.206,-.734,.045,gleam,4);
  }
}

export function fitMotors(g: Sculpt, tier: number, paint: number) {
  if (!tier) return;
  const { x, y, z, r, body, coat, lip } = motors[tier];
  for (const sign of sides) {
    const cx = x*sign;
    g.pad(.474*sign,.262,-.49,.074,.117,.108,steel,.26,8);
    const start = g.points.length;
    // A spun cowl with an inset throat. The last rings double back into
    // the nozzle to catch highlights on the lip and leave a dark interior.
    g.loft(cx,y,-z,[
      [-body,0,cream],[-body+.037,r*.64,cream],[-body+.093,r*.91,paint],
      [-body+.12,r,coat],[-.21,r,coat],[-.193,r*1.02,lip],[-.165,r*1.01,lip],
      [-.142,r*.84,ink],[-.109,r*.76,steel],[-.052,r,ink],[-.024,r*1.04,lip],
      [0,r*.98,lip],[.003,r*.69,cream],[-.021,r*.57,ink],[-.052,r*.44,ink],
      [-.041,r*.28,tier>2?aqua:brass],[-.041,0,cream],
    ], 12);
    g.rotate(start,cx,y,-z,-Math.PI/2,0,0);
    if (tier >= 2) {
      const ring = g.points.length;
      g.loft(cx,y,-z,[
        [-body+.138,r,ink],[-body+.145,r*1.056,cream],
        [-body+.188,r*1.056,cream],[-body+.195,r,ink],
      ],10);
      g.rotate(ring,cx,y,-z,-Math.PI/2,0,0);
    }
    if (tier >= 3) {
      g.pad(cx,y+.113,-z+.242,.038,.124,.157,lip,.42,10,-sign*.11,-.61);
      g.pad(cx,y+.178,-z+.203,.043,.056,.104,tier===4?aqua:cream,.36,8,-sign*.11,-.61);
    }
    if (tier === 4) {
      g.pad(cx,y+.142,-z+.448,.09,.037,.098,ink,.85,10);
      const badge=g.points.length;
      g.star(cx,y+.18,-z+.448,.073,gleam);
      g.rotate(badge,cx,y+.18,-z+.448,-Math.PI/2,0,0);
    }
  }
}
