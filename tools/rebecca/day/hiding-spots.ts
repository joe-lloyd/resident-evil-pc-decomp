/**
 * Spots where the tagged props are clear but a wall, cliff, tank or trunk hid
 * her from the camera that used to hold there, and spots no camera showed her
 * on until a view was added for them (seen.ts, camera-search.ts). The tower's
 * first is where she stands to unlock its door.
 */
export const HIDING_SPOTS: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
  platform: [[18335, 3915], [24710, 3875], [26135, 8940], [25500, 6000], [24500, 10000]],
  depot: [[4900, 6900], [8295, 11025], [12945, 11025], [15615, 8065], [13940, 9690], [5350, 10750], [6250, 10750], [7250, 10750]],
  'logging-road': [[4675, 12665], [17425, 16745], [7055, 10115], [28475, 17255]],
  mess: [[9775, 4845]],
  sawmill: [[19465, 9775], [20315, 12155], [6500, 9840]],
  'tower-foot': [[9943, 12183], [15385, 15215], [30175, 11305], [6545, 9265], [30005, 13345]],
  'tower-stairs': [[6262, 9832], [11532, 8472], [9492, 5922]],
  'tower-top': [[9265, 5525], [5525, 9435], [15045, 10285]],
  quarry: [[14025, 7735], [20315, 11305], [14025, 4335]],
  'mine-entrance': [[19380, 4845]],
  'summit-trail': [[3315, 13005], [14365, 13175], [10625, 3825], [28985, 14195]],
  mast: [[20655, 11815], [16575, 11985], [19465, 5185], [22865, 21675]],
  'lower-yard': [[18020, 4845], [13770, 11305]],
  crash: [[26095, 9775], [13005, 9775]],
  'estate-wall': [[26095, 21420]],
  kennels: [[9095, 16065], [8925, 18785], [7565, 21165], [7395, 13005], [24565, 17255]],
  yard: [[20995, 14365], [4335, 14195], [7990, 18090], [7650, 18600], [7990, 19110]],
  road: [[28645, 9775]],
  'east-path': [[26775, 7395], [5355, 11815]],
  den: [[7905, 15555], [23375, 9265]],
  'camp-yard': [[10795, 25075], [11815, 16405]],
  pond: [[6715, 3995], [9860, 6460]],
  crawl: [[3740, 8840], [12155, 7225], [12155, 5695]],
  cellar: [[14705, 5865], [9605, 3655]],
};

/** A camera has to show her at one of them better than this (floors.ts badness). */
export const IN_VIEW = 1.5;
