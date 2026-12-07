import type { Point } from "../types";

// Original schematic of central Moscow. Display geometry is intentionally simplified.
export const demoBounds = [37.503, 55.710, 37.678, 55.775];
export const demoView: Point = [940, 560];
export const basePadding = 145;

const river: Point[] = [
  [-42,158], [12,159], [61,198], [92,256], [122,276], [162,273], [190,243],
  [226,203], [259,196], [291,243], [339,256], [376,251], [406,263], [425,311],
  [414,362], [371,396], [314,414], [268,436], [256,476], [294,525], [339,546],
  [402,540], [445,505], [471,454], [516,426], [559,412], [598,368], [624,345],
  [663,348], [703,363], [750,373], [780,391], [811,426], [816,463],
  [796,501], [766,527], [763,570], [801,616],
];

const canal: Point[] = [[590,378], [625,393], [655,399], [697,391], [727,398], [761,415], [797,437], [813,456]];
const parks: Point[][] = [
  [[-30,323],[115,302],[189,329],[153,373],[75,404],[-45,387]],
  [[183,49],[273,56],[299,106],[262,158],[221,154],[188,117]],
  [[480,448],[509,429],[545,425],[526,457],[501,498],[468,506]],
  [[383,497],[415,477],[450,467],[443,506],[400,534],[369,532]],
  [[312,468],[329,427],[358,420],[376,435],[349,465],[337,492]],
  [[635,331],[650,288],[670,285],[680,312],[661,336]],
  [[688,26],[750,15],[777,55],[755,87],[716,92],[691,66]],
  [[837,59],[887,29],[954,27],[978,83],[934,119],[874,112]],
  [[846,488],[876,454],[925,450],[970,468],[949,516],[895,529]],
  [[558,485],[590,468],[615,493],[619,539],[571,552]],
  [[590,212],[621,215],[638,237],[619,266],[588,265],[570,249]],
];

const mainRoads: Point[][] = [
  [[-20,353],[80,331],[167,305],[208,304],[270,286],[318,277],[352,268],[391,261],[414,287],[465,281],[504,279],[542,276],[603,267],[647,280],[698,282],[748,263],[814,230],[869,209],[971,212]],
  [[87,-18],[127,37],[153,103],[151,173],[173,249],[208,304],[223,347],[233,397],[239,457],[264,505],[311,550],[383,572],[472,566],[543,550],[617,554],[687,586]],
  [[327,-20],[355,29],[398,54],[431,106],[459,143],[492,159],[521,191],[550,228],[577,267],[593,280],[596,303],[591,327],[580,360],[566,390],[546,420],[528,456],[504,486],[474,518],[436,573]],
  [[405,248],[418,188],[445,151],[492,159],[548,143],[602,125],[675,125],[727,142],[784,161],[811,197],[814,230],[811,271],[829,311],[844,354],[847,417],[831,462],[783,482],[718,480],[662,477],[606,487],[570,476],[528,456],[487,423],[449,390],[433,364],[420,327],[414,287],[405,248]],
  [[-20,97],[89,89],[151,103],[215,115],[286,106],[353,117],[406,138],[445,151],[490,105],[530,55],[533,-12]],
  [[286,-24],[296,33],[311,74],[354,117],[386,163],[415,197],[437,180],[477,189],[509,219],[538,243],[569,277],[589,296],[632,302],[678,284],[721,241],[774,227],[816,230],[864,244],[962,286]],
  [[484,600],[564,575],[606,530],[631,461],[650,407],[662,344],[684,296],[699,254],[707,219],[686,181],[655,150],[632,124],[624,66],[634,-22]],
  [[-25,504],[71,465],[134,428],[233,397],[286,384],[349,372],[394,351],[433,367],[480,403],[506,374],[531,348],[549,320],[553,297],[542,276],[528,249],[509,219]],
  [[210,-30],[204,18],[214,61],[237,98],[265,140],[295,171],[322,197],[353,212],[385,238],[404,248],[443,251],[496,267],[542,276]],
  [[162,587],[209,551],[260,521],[306,485],[349,458],[389,434],[450,390],[494,370],[549,321],[593,302],[655,304],[698,321],[742,330],[781,347],[825,372],[882,400],[963,424]],
  [[603,-24],[595,25],[623,64],[676,78],[734,81],[790,108],[833,133],[876,136],[927,128],[973,110]],
  [[950,326],[904,313],[863,311],[829,310],[783,305],[736,293],[695,282],[663,282],[617,268],[579,265]],
];

const captions: [number, number, string, string?][] = [
  [192,202,"Пресненский"], [480,92,"Тверской"], [360,319,"Арбат"],
  [422,467,"Хамовники"], [737,192,"Басманный"], [690,447,"Замоскворечье"],
  [862,387,"Таганский"], [92,365,"Дорогомилово"],
  [476,503,"Парк Горького", "park"], [250,108,"Красная Пресня", "park"],
  [615,270,"Кремль", "place"], [154,270,"Москва-Сити", "place"],
  [540,409,"Москва-река", "water"],
];

function curved(ctx: CanvasRenderingContext2D, points: Point[]) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (let index = 1; index < points.length - 1; index += 1) {
    const [x, y] = points[index];
    const [nextX, nextY] = points[index + 1];
    ctx.quadraticCurveTo(x, y, (x + nextX) / 2, (y + nextY) / 2);
  }
  ctx.lineTo(...points[points.length - 1]);
}

function stroke(ctx: CanvasRenderingContext2D, points: Point[], width: number, color: string) {
  curved(ctx, points);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function random(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

type Neighborhood = [number, number, number, number, number];

const neighborhoods: Neighborhood[] = [
  [87,145,480,270,-0.27], [274,157,207,225,0.32], [441,115,211,206,0.53],
  [647,114,316,248,-0.34], [878,158,267,248,0.23], [117,394,356,265,-0.15],
  [364,388,229,198,-0.55], [581,359,214,167,0.55], [741,409,232,160,0.24],
  [913,390,242,240,0.3], [148,524,359,229,-0.36], [534,532,221,153,-0.27],
  [688,536,202,155,0.28], [127,-41,350,176,0.22], [476,-50,470,186,-0.25],
  [795,-55,402,185,0.14], [166,631,424,180,0.27], [507,658,338,181,-0.2],
  [826,619,346,218,-0.35],
];

function streets(ctx: CanvasRenderingContext2D, [x, y, width, height, angle]: Neighborhood, seed: number) {
  const rng = random(seed);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const columns = Math.floor(width / 25);
  const rows = Math.floor(height / 21);
  for (let col = 0; col < columns; col += 1) {
    for (let row = 0; row < rows; row += 1) {
      const blockX = col * 25 - width / 2;
      const blockY = row * 21 - height / 2;
      if ((blockX / (width * 0.58)) ** 2 + (blockY / (height * 0.59)) ** 2 > 1 || rng() < .08) continue;
      ctx.fillStyle = rng() < .36 ? "#e3e8e7" : "#e3e8ea";
      ctx.fillRect(blockX + 2, blockY + 2, 22, 18);
      ctx.fillStyle = "#dbe1e3";
      if (rng() > .24) ctx.fillRect(blockX + 5, blockY + 5, 6 + rng() * 8, 4 + rng() * 3);
      if (rng() > .42) ctx.fillRect(blockX + 9, blockY + 12, 7 + rng() * 5, 4 + rng() * 2);
      ctx.strokeStyle = "#f8f9f8";
      ctx.lineWidth = rng() > .8 ? 2.2 : 1.3;
      ctx.beginPath();
      ctx.moveTo(blockX, blockY + 21);
      ctx.lineTo(blockX, blockY);
      ctx.lineTo(blockX + 25, blockY);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function makeBasemap() {
  const canvas = document.createElement("canvas");
  canvas.width = 1880;
  canvas.height = (demoView[1] + 2 * basePadding) * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Отрисовка карты недоступна.");
  ctx.scale(2, 2);
  ctx.fillStyle = "#e8ecec";
  ctx.fillRect(0, 0, demoView[0], demoView[1] + 2 * basePadding);
  ctx.translate(0, basePadding);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  neighborhoods.forEach((area, index) => streets(ctx, area, 193 + index));
  for (const park of parks) {
    curved(ctx, [...park, park[0]]);
    ctx.fillStyle = "#dce8dc";
    ctx.strokeStyle = "#cfded2";
    ctx.lineWidth = 1;
    ctx.fill();
    ctx.stroke();
  }
  stroke(ctx, river, 33, "#b1cbd5");
  stroke(ctx, river, 30, "#c1d8e1");
  stroke(ctx, canal, 14, "#b1cbd5");
  stroke(ctx, canal, 11, "#c1d8e1");
  for (const road of mainRoads) stroke(ctx, road, 5.4, "#d6dde0");
  for (const road of mainRoads) stroke(ctx, road, 3.5, "#fdfdfb");
  for (const [x, y, label, kind] of captions) {
    ctx.textAlign = "center";
    ctx.font = kind ? "italic 10px sans-serif" : "600 11px sans-serif";
    ctx.strokeStyle = "#f6f8f5";
    ctx.lineWidth = 2.8;
    if (kind !== "water") ctx.strokeText(label, x, y);
    ctx.fillStyle = kind === "park" ? "#4a6c57" : kind === "water" ? "#4b7587" : "#5a6972";
    ctx.fillText(label, x, y);
  }
  return canvas;
}
