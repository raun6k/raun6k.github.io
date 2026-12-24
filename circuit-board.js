(() => {
"use strict";
// A pixel-art circuit board. All artwork is drawn at its native 220 × 220
// resolution, so the same animation can be embedded at any display size.
const BOARD_SIZE = 220;

const WHITE = 246;
const LIGHT = 188;
const MID = 94;
const DARK = 43;
const BLACK = 0;
const shades = Array.from({ length: 256 }, (_, value) => `rgb(${value},${value},${value})`);
const clamp = (value) => Math.max(0, Math.min(255, Math.round(value)));
const wave = (value) => (Math.sin(value) + 1) / 2;
const fract = (value) => value - Math.floor(value);

function createCircuitBoard() {
  const art = [];
  const motion = [];
  const overlay = [];
  const add = (collection, draw) => collection.push(draw);

  function rectangle(ctx, x, y, w, h, shade = WHITE) {
    ctx.fillStyle = shades[clamp(shade)];
    ctx.fillRect(x, y, w, h);
  }

  function box(ctx, x, y, w, h, shade = WHITE) {
    rectangle(ctx, x, y, w, 1, shade);
    rectangle(ctx, x, y + h - 1, w, 1, shade);
    rectangle(ctx, x, y + 1, 1, h - 2, shade);
    rectangle(ctx, x + w - 1, y + 1, 1, h - 2, shade);
  }

  function pixels(points) {
    const result = [];
    for (let i = 1; i < points.length; i++) {
      let [x, y] = points[i - 1];
      const [endX, endY] = points[i];
      const dx = Math.abs(endX - x), dy = -Math.abs(endY - y);
      const sx = x < endX ? 1 : -1, sy = y < endY ? 1 : -1;
      let error = dx + dy;
      while (true) {
        if (!result.length || result.at(-1)[0] !== x || result.at(-1)[1] !== y) result.push([x, y]);
        if (x === endX && y === endY) break;
        const next = 2 * error;
        if (next >= dy) { error += dy; x += sx; }
        if (next <= dx) { error += dx; y += sy; }
      }
    }
    return result;
  }

  function path(points, shade = WHITE, pattern = [1]) {
    const line = pixels(points);
    add(art, (ctx) => line.forEach(([x, y], i) => {
      if (pattern[i % pattern.length]) rectangle(ctx, x, y, 1, 1, shade);
    }));
  }

  function rect(x, y, w, h, shade = WHITE) {
    add(art, (ctx) => rectangle(ctx, x, y, w, h, shade));
  }

  function outline(x, y, w, h, shade = WHITE) {
    add(art, (ctx) => box(ctx, x, y, w, h, shade));
  }

  // Light travels in the drawing direction. A compact leading edge and a
  // longer, soft tail give each packet a sense of direction through corners.
  function packetEnergy(distance, cycle, time, speed, phase, width, copies) {
    let energy = 0;
    for (let j = 0; j < copies; j++) {
      const head = fract(time * speed + phase + j / copies) * cycle - width;
      const offset = head - distance;
      const spread = offset < 0 ? width * .34 : width;
      if (Math.abs(offset) < spread) {
        energy = Math.max(energy, Math.cos(Math.PI * .5 * offset / spread) ** 2);
      }
    }
    return energy;
  }

  function trace(points, { base = 57, peak = 252, speed = 0.19, phase = 0, dots = 0, width = 15, copies = 1, dottedSection, fringe = false } = {}) {
    const line = pixels(points);
    const cycle = line.length + width * 2 + 5;
    const intensity = (index, time) => packetEnergy(index, cycle, time, speed, phase, width, copies);
    add(motion, (ctx, t) => {
      for (let i = 0; i < line.length; i++) {
        const [x, y] = line[i];
        const diagonal = dottedSection?.(x, y);
        const spacing = diagonal ? 2 : dots;
        if (spacing && i % spacing !== 0) continue;
        const floor = diagonal ? Math.max(base, 124) : base;
        const idle = floor * (.76 + .24 * wave(i * .24 + phase * 4));
        const level = idle + (peak - idle) * intensity(i, t);
        if (fringe && !diagonal && line[i + 1]?.[0] === x) {
          rectangle(ctx, x + 1, y, 1, 1, level * .23);
        }
        rectangle(ctx, x, y, 1, 1, level);
      }
    });
    return (x, y) => {
      const index = line.findIndex(([px, py]) => px === x && py === y);
      return (t) => index < 0 ? 0 : intensity(index, t);
    };
  }

  // A tiny plated through-hole. The outer contact remains visible while
  // the inner pixel responds to the neighboring trace.
  function via(x, y, signal = () => 0) {
    add(overlay, (ctx, t) => {
      rectangle(ctx, x, y, 1, 1, 22 + 228 * signal(t));
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        rectangle(ctx, x + dx, y + dy, 1, 1, 138 + 108 * signal(t));
      }
    });
  }

  function dotGrid(x, y, w, h, spacing = 3, shade = DARK, phase = 0, animate = false) {
    const spots = [];
    for (let j = 0; j < h; j += spacing) {
      for (let i = 0; i < w; i += spacing) spots.push([x + i, y + j]);
    }
    add(animate ? motion : art, (ctx, t = 0) => {
      for (const [px, py] of spots) {
        const brightness = animate ? shade + 105 * wave(t * 1.65 - py * 0.24 - px * .055 + phase) ** 5 : shade;
        rectangle(ctx, px, py, 1, 1, brightness);
      }
    });
  }

  function checker(x, y, w, h, phase = 0, clip = () => true) {
    add(motion, (ctx, t) => {
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          if ((i + j) % 2 || !clip(i, j)) continue;
          const brightness = 48 + 152 * wave(t * 1.08 + phase - i * 0.085 - j * 0.14) ** 2;
          rectangle(ctx, x + i, y + j, 1, 1, brightness);
        }
      }
    });
  }

  function ring(cx, cy, radius, shade = WHITE, dotted = false) {
    // A rasterized circle with its perimeter snapped to the pixel grid.
    const perimeter = new Map();
    for (let angle = 0; angle < 360; angle += 0.7) {
      const radians = angle * Math.PI / 180;
      const x = Math.round(cx + radius * Math.cos(radians));
      const y = Math.round(cy + radius * Math.sin(radians));
      perimeter.set(`${x},${y}`, [x, y, angle]);
    }
    add(art, (ctx) => {
      for (const [x, y, angle] of perimeter.values()) {
        if (!dotted || Math.floor(angle / 9) % 2 === 0) rectangle(ctx, x, y, 1, 1, shade);
      }
    });
  }

  function terminal(x, y, size = 5, phase = 0, blinking = false, signal) {
    add(overlay, (ctx, t) => {
      rectangle(ctx, x, y, size, size, BLACK);
      box(ctx, x, y, size, size);
      if (blinking && size > 4) {
        const v = 20 + 222 * (signal ? signal(t) : wave(t * 2 + phase) ** 7);
        rectangle(ctx, x + 2, y + 2, size - 4, size - 4, v);
      }
    });
  }

  function junction(x, y, signal = () => 0) {
    add(overlay, (ctx, t) => {
      rectangle(ctx, x, y, 1, 1, 20 + 218 * signal(t));
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        rectangle(ctx, x + dx, y + dy, 1, 1, WHITE);
      }
    });
  }

  function socket(x, y, phase = 0) {
    ring(x, y, 3);
    ring(x, y, 2, MID);
    add(motion, (ctx, t) => rectangle(ctx, x, y, 1, 1, 25 + 190 * wave(t * 2.2 + phase) ** 5));
  }

  function diode(x, y, phase = 0) {
    outline(x, y, 5, 6);
    rect(x + 1, y + 1, 3, 1, LIGHT);
    add(motion, (ctx, t) => rectangle(ctx, x + 1, y + 3, 3, 2, 25 + 215 * wave(t * 1.7 + phase) ** 4));
  }

  function pins(x, y, count, length, spacing = 2, vertical = true, shade = WHITE) {
    for (let i = 0; i < count; i++) {
      rect(x + (vertical ? i * spacing : 0), y + (vertical ? 0 : i * spacing), vertical ? 1 : length, vertical ? length : 1, shade);
    }
  }

  function ribbon(x, y, count, length, spacing = 2, phase = 0) {
    for (let i = 0; i < count; i++) {
      const px = x + i * spacing;
      add(motion, (ctx, t) => {
        // Parallel filaments carry the same wave with a slight phase shift.
        const front = fract(t * .24 + phase * .13 - i * .012) * (length + 22) - 11;
        for (let j = 0; j < length; j++) {
          const end = 142 * Math.exp(-Math.min(j, length - 1 - j) * .19);
          const offset = front - j;
          const signal = 192 * Math.exp(-(offset ** 2) / (offset < 0 ? 14 : 78));
          const brightness = 33 + end + signal;
          rectangle(ctx, px, y + j, 1, 1, brightness);
          if (length >= 14 && i < count - 1) {
            rectangle(ctx, px + 1, y + j, 1, 1, brightness * .24);
          }
        }
      });
    }
  }

  function chip(x, y, w, h, count, phase = 0) {
    outline(x, y, w, h);
    rect(x + 1, y + 1, w - 2, h - 2, BLACK);
    ribbon(x + 3, y + 2, count, h - 4, 2, phase);
    path([[x + 2, y + 1], [x + w - 3, y + 1]], MID, [1, 0]);
    path([[x + 2, y + h - 2], [x + w - 3, y + h - 2]], LIGHT, [1, 0]);
    for (const side of [-1, 1]) {
      const px = side < 0 ? x - 3 : x + w + 2;
      path([[px, y + 3], [px + (side < 0 ? -1 : 1), y + 4], [px + (side < 0 ? -1 : 1), y + h - 5], [px, y + h - 4]], LIGHT);
      rect(px, y + 4, 1, h - 8, WHITE);
    }
  }

  // Perimeter and top-left multilayer routing.
  path([[0, 60], [0, 1], [1, 0], [14, 0], [16, 2], [16, 15], [13, 16], [2, 16]], WHITE);
  outline(2, 1, 12, 14); pins(4, 4, 4, 9, 2, true, MID); rect(3, 2, 2, 1); rect(11, 13, 2, 1);
  path([[17, 0], [22, 0], [22, 2], [39, 2], [39, 0], [46, 0], [46, 13], [44, 15], [44, 25], [46, 27], [46, 32], [44, 33], [16, 33], [13, 30], [13, 19], [15, 16]]);
  checker(16, 3, 29, 30, 1.2, (x, y) => !(x >= 8 && x <= 19 && y < 22) && !(x > 27 && y > 26));
  path([[22, 4], [39, 4]]); path([[24, 7], [24, 18], [27, 21], [34, 21], [37, 18], [37, 7]]);
  ribbon(27, 7, 4, 12, 2, 0.2); pins(28, 22, 3, 3, 3); rect(30, 26, 1, 2, LIGHT);
  path([[20, 0], [22, 0], [22, 2], [38, 2], [38, 0], [47, 0], [47, 15]], LIGHT);
  path([[47, 1], [60, 1], [60, 13], [47, 13], [47, 25], [65, 25], [65, 13], [75, 13]], WHITE);
  checker(48, 2, 12, 11, 0.7); checker(48, 27, 24, 5, 2.8);
  path([[47, 28], [51, 28], [51, 34], [72, 34], [72, 27], [69, 27]]);
  path([[62, 0], [111, 0], [111, 25], [93, 25], [93, 14], [101, 14], [105, 9], [109, 9]], WHITE);
  dotGrid(64, 2, 11, 22, 3, 40, 0.4, true);
  dotGrid(77, 2, 16, 5, 4, 40, 0.4, true);
  dotGrid(94, 2, 15, 22, 3, 40, 0.4, true);
  dotGrid(77, 19, 16, 5, 4, 40, 0.4, true);
  outline(77, 8, 15, 9); rect(78, 9, 13, 7, BLACK); pins(81, 5, 3, 2); pins(81, 18, 3, 2);
  pins(74, 10, 3, 2, 2, false); pins(93, 10, 3, 2, 2, false);
  for (let x = 80; x <= 86; x += 2) path([[x, 14], [x + 2, 12]], LIGHT, [1, 0]);
  rect(82, 0, 1, 4, MID); rect(84, 0, 1, 4); rect(87, 0, 1, 4, MID);
  path([[47, 0], [47, 24]], LIGHT, [1, 0]); path([[48, 34], [48, 43], [49, 44]], LIGHT, [1, 0]);
  outline(47, 36, 5, 5, LIGHT); rect(48, 37, 3, 3, BLACK);
  for (let i = 0; i < 3; i++) {
    trace([[4 + i * 3, 18], [4 + i * 3, 31 - i], [9 + i, 36 - i], [19, 36 - i], [23, 38], [45, 38]], { phase: i * .15, base: 40 });
    trace([[27 + i * 2, 38 + i * 2], [41, 38 + i * 2], [43, 42 + i], [53, 42 + i]], { phase: .23 * i, dots: 2 });
  }
  pins(2, 18, 3, 7, 2, true, LIGHT); pins(24, 35, 7, 3, 2, true, LIGHT);
  ring(6, 29, 1, MID); rect(53, 38, 11, 1, LIGHT); rect(53, 40, 7, 1, MID);
  trace([[53, 38], [77, 38], [79, 36], [79, 23], [79, 19]], { phase: .4, base: 58 });
  trace([[87, 18], [87, 29], [91, 32], [103, 32], [106, 35], [106, 40]], { phase: .7, width: 16 });
  trace([[49, 44], [49, 51], [52, 53], [69, 53], [72, 56], [72, 64]], { phase: .12, dots: 2, base: 125, peak: 255 });
  for (let i = 0; i < 2; i++) trace([[110 + i * 2, 27], [110 + i * 2, 37], [113 + i * 2, 41], [118 + i * 2, 41], [120 + i * 2, 44], [120 + i * 2, 65], [117 + i * 2, 72]], { phase: i * .2, dots: 2, base: 55 });

  // Top-center CPU, its two circular contacts and the long signal bus.
  path([[113, 0], [154, 0]]); rect(113, 2, 10, 1, WHITE); rect(136, 2, 9, 1); rect(147, 2, 7, 1);
  outline(129, 0, 10, 8); rect(131, 1, 2, 2, BLACK); rect(135, 1, 2, 2, BLACK);
  path([[130, 4], [132, 6], [134, 4], [136, 6], [138, 4]], WHITE); rect(132, 8, 5, 1);
  for (let i = 0; i < 3; i++) {
    path([[113, 4 + i * 2], [126 - i * 2, 4 + i * 2], [126 - i * 2, 10 + i]], LIGHT, [1, 1, 1, 0]);
    path([[141 + i * 2, 4 + i], [153 - i * 2, 4 + i], [153 - i * 2, 13 + i]], LIGHT, [1, 0]);
  }
  pins(114, 4, 4, 2, 3, false); pins(152, 4, 4, 2, 3, false);
  pins(126, 10, 8, 3, 2); rect(123, 14, 5, 1, MID); rect(140, 14, 5, 1, MID);
  socket(117, 19, .8); socket(150, 19, 2.1);
  path([[124, 13], [124, 18], [128, 18]], MID); path([[142, 13], [142, 18], [138, 18]], MID);
  trace([[117, 24], [117, 36], [122, 36]], { phase: .41, base: 72 });
  trace([[150, 24], [150, 36], [144, 36]], { phase: .74, base: 72 });
  trace([[130, 14], [130, 31]], { phase: .18 }); trace([[134, 14], [134, 31]], { phase: .44 });
  trace([[138, 14], [138, 31]], { phase: .68 });
  rect(127, 30, 3, 1, LIGHT); rect(138, 30, 3, 1, LIGHT); rect(125, 32, 17, 2); rect(126, 69, 15, 2);
  ribbon(126, 35, 8, 33, 2, 1.3);
  trace([[88, 20], [88, 38], [85, 41]], { phase: .32 });
  for (let i = 0; i < 3; i++) {
    trace([[81, 47 + i * 2], [99, 47 + i * 2]], { phase: .45 + i * .12, width: 6, base: 70 });
  }
  outline(99, 45, 14, 9); rect(100, 46, 12, 1, LIGHT); rect(100, 52, 12, 1, LIGHT);
  for (let i = 0; i < 3; i++) {
    outline(100 + i * 4, 47, 4, 4);
    rect(101 + i * 4, 48, 2, 2, BLACK);
  }
  ribbon(100, 55, 6, 15, 2, 2.9); rect(101, 70, 11, 1, LIGHT);
  for (let i = 0; i < 3; i++) trace([[81 + i * 2, 52], [81 + i * 2, 63], [79 + i * 2, 65]], { phase: i * .3, base: 40 });

  // Upper-right banks, radial hub and its dotted connectors.
  path([[155, 0], [177, 0]], WHITE, [1, 1, 1, 0]); pins(162, 0, 4, 7, 2, true, LIGHT);
  outline(161, 9, 11, 15, LIGHT); dotGrid(162, 10, 9, 12, 2, 115, .4, true);
  pins(159, 10, 6, 1, 2, false, LIGHT); pins(173, 10, 6, 1, 2, false, LIGHT);
  pins(162, 25, 5, 4, 2); rect(163, 30, 7, 1); rect(165, 32, 3, 2, LIGHT);
  outline(179, 0, 24, 18); ribbon(181, 2, 10, 15, 2, 2.3);
  for (let i = 0; i < 6; i++) trace([[181 + 3 * i, 19], [181 + 3 * i, 29 + 2 * i], [185 + 3 * i, 33 + 2 * i], [205, 33 + 2 * i]], { dots: 2, phase: i * .12, base: 45, peak: 181, width: 9 });
  path([[203, 0], [218, 0], [219, 1], [219, 31], [213, 31], [213, 43], [219, 43]]);
  dotGrid(205, 2, 10, 7, 2, 60, 1.2, true); terminal(214, 2, 4, 1);
  add(overlay, (ctx, t) => rectangle(ctx, 215, 3, 2, 2, 95 + 120 * wave(t * 1.5) ** 3));
  outline(204, 10, 14, 7); rect(205, 12, 12, 3, MID);
  rect(208, 18, 2, 3); rect(214, 18, 2, 3); path([[211, 23], [217, 23], [217, 21]], LIGHT);
  pins(210, 26, 7, 3, 2, false); pins(216, 25, 8, 3, 2, false);
  outline(216, 31, 4, 12); rect(217, 33, 2, 7, DARK); rect(204, 44, 16, 2); rect(201, 47, 14, 1, LIGHT);
  const cx = 167, cy = 51;
  ring(cx, cy, 13, LIGHT, true); ring(cx, cy, 11, WHITE, true); ring(cx, cy, 10, MID); ring(cx, cy, 8, DARK);
  path([[154, 48], [154, 54]], WHITE); path([[180, 48], [180, 54]], WHITE);
  rect(163, 38, 8, 1); rect(164, 64, 6, 1); pins(165, 35, 3, 2); pins(164, 63, 4, 2);
  add(motion, (ctx, t) => {
    // A rotating highlight travels along the fixed radial spokes.
    const rotation = t * 0.72;
    for (let sector = 0; sector < 8; sector++) {
      const angle = sector * Math.PI / 4;
      const brightness = 30 + 205 * wave(angle - rotation) ** 5;
      const spoke = pixels([[cx, cy], [cx + Math.round(9 * Math.cos(angle)), cy + Math.round(9 * Math.sin(angle))]]);
      for (const [x, y] of spoke) rectangle(ctx, x, y, 1, 1, brightness);
      for (let r = 5; r <= 8; r++) {
        const a = angle + .16;
        rectangle(ctx, cx + Math.round(r * Math.cos(a)), cy + Math.round(r * Math.sin(a)), 1, 1, brightness * .55);
      }
    }
    for (let k = 0; k < 32; k++) {
      const angle = k * Math.PI / 16;
      const value = 35 + 180 * wave(angle - rotation) ** 8;
      rectangle(ctx, cx + Math.round(11 * Math.cos(angle)), cy + Math.round(11 * Math.sin(angle)), 1, 1, value);
    }
  });
  for (let k = 0; k < 4; k++) {
    const angle = k * Math.PI / 2 + Math.PI / 8;
    const a = [cx + Math.round(5 * Math.cos(angle)), cy + Math.round(5 * Math.sin(angle))];
    const b = [cx + Math.round(8 * Math.cos(angle)), cy + Math.round(8 * Math.sin(angle))];
    path([a, b], LIGHT, [1, 0]);
  }
  ring(cx, cy, 4, 38, true);
  path([[cx - 3, cy], [cx + 3, cy]], MID); path([[cx, cy - 3], [cx, cy + 3]], MID);
  trace([[167, 66], [167, 73], [164, 77], [146, 77]], { dots: 2, phase: .35, base: 55, width: 12 });
  trace([[184, 50], [187, 50], [188, 53], [187, 57], [189, 61], [189, 65]], { dots: 2, phase: .1, base: 64 });

  // Left-edge ports and the tall mid-left controller.
  path([[0, 61], [4, 61], [8, 64], [8, 70], [4, 73], [0, 73], [0, 105]]);
  outline(1, 63, 6, 8); rect(2, 64, 4, 6, MID); rect(9, 65, 1, 4); pins(11, 65, 2, 2, 2, false);
  trace([[13, 67], [31, 67], [32, 65], [32, 60], [29, 58], [22, 58]], { phase: .35, base: 49 });
  for (let i = 0; i < 3; i++) trace([[17 + i * 2, 39], [20 + i * 2, 43], [29 + i * 2, 43], [33 + i * 2, 46], [33 + i * 2, 55]], { phase: i * .2, base: 45, width: 8 });
  outline(15, 49, 9, 6); dotGrid(17, 50, 6, 4, 2, 120, 1, true); rect(18, 56, 3, 1, LIGHT); trace([[20, 57], [20, 87]], { dots: 2, base: 75, phase: .48 });
  terminal(38, 56, 7, 2);
  add(overlay, (ctx, t) => {
    rectangle(ctx, 40, 58, 3, 1, WHITE);
    rectangle(ctx, 40, 60, 3, 1, 85 + 160 * wave(t * 1.9) ** 4);
  });
  rect(37, 59, 1, 1); rect(45, 59, 2, 1);
  trace([[45, 59], [55, 59], [57, 61], [57, 65], [60, 67], [69, 67]], { phase: .45, base: 65 });
  trace([[39, 64], [39, 77], [36, 77], [36, 79]], { dots: 2, phase: .54 });
  socket(71, 67, 0.7); ring(71, 67, 4, LIGHT, true); rect(65, 67, 2, 1); rect(75, 67, 2, 1);
  trace([[76, 67], [83, 67], [83, 61], [83, 52]], { phase: .1, base: 71 });
  trace([[71, 71], [71, 79]], { phase: .8, base: 100 }); rect(68, 79, 7, 1); rect(67, 81, 9, 1); pins(67, 83, 5, 3, 2);
  for (let i = 0; i < 6; i++) rect(4, 77 + i * 2, 11 - (i > 2 ? 2 : 0), 1);
  rect(4, 89, 1, 6); rect(7, 87, 1, 6); dotGrid(10, 86, 9, 7, 2, 78, .6, true);
  for (let i = 0; i < 3; i++) trace([[19 + i * 2, 86], [19 + i * 2, 94], [16 + i * 2, 97], [11 + i * 2, 97], [10 + i * 2, 104], [10 + i * 2, 111], [13 + i * 2, 114], [16 + i * 2, 114]], { phase: i * .19, base: 60 });
  pins(0, 97, 6, 5, 2, false); pins(0, 110, 4, 4, 2, false); rect(4, 117, 1, 4);
  rect(32, 79, 10, 1); rect(31, 81, 12, 1); ribbon(31, 84, 6, 11, 2, .3); rect(29, 95, 16, 1);
  outline(28, 97, 18, 32); outline(29, 98, 16, 30, MID); rect(30, 99, 14, 28, BLACK);
  dotGrid(31, 100, 13, 26, 3, 46, 0.8, true);
  for (let i = 0; i < 5; i++) rect(22, 104 + i * 3, 5, 1, WHITE);
  path([[22, 103], [20, 105], [20, 118], [22, 120], [25, 120]], WHITE); rect(18, 109, 1, 6, LIGHT);
  rect(30, 130, 15, 1); pins(31, 132, 6, 4, 2); pins(33, 137, 4, 2, 2, true, MID);
  path([[27, 138], [46, 138], [47, 140], [46, 142], [27, 142], [26, 140], [27, 138]]);
  dotGrid(29, 140, 16, 1, 2, 130, .8, true);
  for (let i = 0; i < 3; i++) trace([[8 + i * 2, 117], [8 + i * 2, 137], [12 + i, 140], [25, 140]], { phase: .25 * i, base: 40 });
  trace([[35, 143], [35, 145], [43, 145], [45, 147]], { base: 128, peak: 255, dots: 2, phase: .41 });

  // Two wide pin assemblies and their seven parallel return traces.
  chip(53, 89, 35, 10, 15, .2); chip(53, 100, 35, 11, 15, 2.5);
  rect(56, 88, 29, 1); rect(55, 111, 31, 1); rect(51, 96, 1, 3, MID); rect(89, 96, 1, 3, MID);
  for (let i = 0; i < 6; i++) {
    const x = 58 + 5 * i;
    trace([[x, 113], [x, 131], [x - 5, 136], [x - 5, 140]], { phase: .1 + i * .13, dots: 2, base: 64, peak: 226, width: 11 });
    rect(x - 6, 138, 2, 2, LIGHT);
  }
  path([[81, 140], [89, 140], [89, 147], [92, 147]], MID);
  path([[81, 74], [80, 75], [80, 78], [81, 79]], LIGHT);
  path([[87, 74], [88, 75], [88, 78], [87, 79]], MID);
  diode(82, 74, .8); trace([[80, 76], [76, 76], [76, 84], [80, 84]], { phase: .3, base: 55 });
  trace([[87, 77], [96, 77]], { phase: .6, dots: 2, base: 60 });
  trace([[85, 81], [96, 81]], { phase: .2, base: 70 });

  // The central bus fans out into a matrix of seven staggered channels.
  path([[98, 73], [143, 73], [144, 74], [144, 81], [143, 82], [98, 82], [97, 81], [97, 74], [98, 73]]);
  rect(99, 75, 43, 6, BLACK); dotGrid(100, 76, 42, 5, 3, 94, 2, true);
  path([[101, 72], [140, 72]], LIGHT); rect(146, 76, 2, 3, WHITE); rect(95, 76, 1, 3, LIGHT);
  const junctions = [151, 161, 139, 131, 157, 147, 166, 125];
  for (let i = 0; i < 8; i++) {
    const x = 102 + i * 5;
    const right = x + 14;
    rect(x - 1, 84, 3, 1, WHITE);
    // A single continuous signal crosses the launch pin, stepped diagonal,
    // and long return rail. The pad lights as that same signal arrives.
    const activity = trace([[x, 86], [x, 103], [right, 117], [right, 174]], {
      phase: .12 - i * .075,
      speed: .17,
      base: 71,
      peak: 255,
      width: 23,
      copies: 2,
      fringe: true,
      dottedSection: (_, y) => y > 103 && y < 117,
    });
    junction(x, 103, activity(x, 103));
    junction(right, 117, activity(right, 117));
    const padY = junctions[i];
    terminal(right - 2, padY - 2, 5, 0, true, activity(right, padY));
    rect(right + 1, padY + 3, 1, 2, MID);
  }
  path([[110, 175], [153, 175]], LIGHT, [1, 0]);
  trace([[115, 151], [103, 151], [103, 170]], { phase: .37, base: 73, width: 11 });
  trace([[104, 153], [104, 170]], { phase: .58, base: 52 });
  trace([[106, 154], [106, 170]], { phase: .7, base: 46 });
  terminal(80, 149, 5); terminal(94, 156, 5); terminal(81, 178, 5);
  path([[85, 151], [90, 151], [90, 145], [94, 148], [94, 156]], MID);
  trace([[102, 175], [90, 175], [87, 173], [87, 162], [83, 162], [83, 177]], { phase: .48, base: 45 });
  terminal(101, 171, 10); rect(102, 172, 8, 6, BLACK);
  add(overlay, (ctx, t) => rectangle(ctx, 102, 173, 8, 5, 24 + 205 * wave(t * 1.35 + .7) ** 6));

  // A modular column on the right, fed by the radial hub.
  for (let i = 0; i < 5; i++) rect(185 + 2 * i, 65 + (i % 2), 1, 3, LIGHT);
  rect(181, 69, 14, 1, MID); rect(180, 71, 16, 3, LIGHT); rect(179, 75, 18, 1); rect(178, 77, 21, 1, MID);
  outline(175, 81, 26, 10, LIGHT); ribbon(177, 82, 12, 8, 2, 3.1);
  outline(174, 92, 27, 43, WHITE); outline(176, 94, 23, 39, MID);
  dotGrid(175, 93, 25, 4, 2, 63, 1.7, true);
  dotGrid(175, 97, 3, 30, 2, 63, 1.7, true);
  dotGrid(198, 97, 3, 30, 2, 63, 1.7, true);
  rect(178, 97, 19, 30, BLACK);
  dotGrid(178, 97, 19, 30, 2, 68, 2.8, true);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 2; col++) {
      const x = 182 + col * 10, y = 101 + row * 10;
      add(motion, (ctx, t) => {
        const pulse = wave(t * 2.2 + row * 1.4 + col * 2.1);
        const brightness = 100 + 155 * pulse;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (Math.abs(dx) + Math.abs(dy) > 3) continue;
            const v = dx === 0 && dy === 0 ? BLACK : brightness;
            rectangle(ctx, x + dx, y + dy, 1, 1, v);
          }
        }
        if (pulse > .57) {
          for (const [dx, dy] of [[-3,0],[3,0],[0,-3],[0,3]]) rectangle(ctx, x + dx, y + dy, 1, 1, 151);
        }
      });
    }
  }
  dotGrid(176, 129, 24, 5, 2, 95, .2, true);
  for (let i = 0; i < 4; i++) trace([[172 - i * 3, 83 + i * 3], [169 - i * 3, 86 + i * 3], [169 - i * 3, 125], [151, 125]], { phase: .18 * i, base: 55, width: 12 });
  trace([[176, 136], [176, 140]], { phase: .8, base: 60 });
  trace([[199, 136], [199, 140]], { phase: .2, base: 60 });
  terminal(171, 139, 7, .3); terminal(196, 139, 7, 1.3);
  trace([[178, 142], [195, 142]], { phase: .14, base: 55, width: 8 });
  trace([[178, 145], [183, 146], [195, 146]], { phase: .55, base: 64 });
  trace([[173, 147], [168, 147], [168, 153], [200, 153]], { phase: .77, base: 70, width: 11 });
  trace([[203, 143], [211, 143], [211, 157]], { phase: .31, base: 80 });
  path([[207, 152], [213, 152], [216, 149], [216, 145], [219, 145]], MID);

  trace([[206, 145], [206, 148], [203, 148], [203, 156]], { phase: .81, base: 54, width: 7 });
  trace([[180, 147], [180, 151], [177, 152], [177, 155], [175, 155]], { phase: .61, base: 62 });
  path([[172, 147], [172, 151], [171, 151], [171, 156]], DARK);
  path([[202, 75], [202, 79], [201, 79], [201, 83]], MID, [1, 0]);
  path([[208, 114], [208, 116], [210, 116]], LIGHT, [1, 0]);

  // Fine conductors and a stack of edge connectors along the right side.
  terminal(214, 51, 6); pins(206, 49, 3, 2, 2); pins(210, 49, 2, 5, 2);
  for (let i = 0; i < 4; i++) trace([[201 + i * 3, 48], [201 + i * 3, 67 + i * 2], [204 + i * 3, 70 + i], [212, 70 + i]], { phase: i * .17, base: 52, peak: 210 });
  path([[213, 60], [219, 60], [219, 63], [215, 63], [215, 67], [219, 67], [219, 75], [216, 75], [216, 71], [212, 71], [212, 76], [219, 76]]);
  pins(211, 80, 16, 6, 2, false, LIGHT); rect(216, 79, 1, 32); rect(219, 79, 1, 33); dotGrid(218, 80, 1, 31, 2, 118, 0, true);
  rect(206, 80, 1, 24); rect(207, 81, 1, 19, MID); rect(205, 106, 3, 1, MID);
  for (let i = 0; i < 6; i++) rect(205, 107 + i * 2, 3, 1, i === 1 ? LIGHT : DARK);
  terminal(205, 120, 4); path([[210, 123], [210, 118], [213, 118], [213, 117], [219, 117], [219, 126], [213, 126], [210, 123]]);
  dotGrid(212, 119, 7, 6, 2, 130, 1, true); rect(211, 122, 7, 1, WHITE);
  trace([[215, 129], [215, 137], [219, 137]], { phase: .7, base: 45 });
  trace([[206, 125], [206, 132], [209, 134], [213, 134], [213, 139]], { phase: .31, base: 56 });
  path([[219, 146], [219, 178], [217, 180], [217, 158]], LIGHT); pins(215, 149, 3, 3, 2, false); pins(215, 157, 3, 2, 2, false);
  outline(216, 162, 4, 18); rect(217, 165, 2, 12, BLACK);

  // Lower-left circular memory array with a traveling scan line.
  const mx = 48, my = 171, mr = 22;
  ring(mx, my, mr, WHITE); ring(mx, my, mr - 2, MID, true);
  add(motion, (ctx, t) => {
    const scan = (fract(t * .18 + .14) * 60) - 30;
    for (let y = -20; y <= 20; y += 2) {
      const range = Math.floor(Math.sqrt(20.6 ** 2 - y ** 2));
      const offset = scan - y;
      const band = Math.exp(-(offset ** 2) / (offset > 0 ? 62 : 12));
      const background = 57 + 37 * wave(y * .29 - t * 1.5);
      for (let x = -range; x <= range; x++) {
        const value = background + band * 145 + 13 * wave(x * .8 + y * .4);
        rectangle(ctx, mx + x, my + y, 1, 1, x % 2 === 0 ? value : value * .39);
      }
    }
  });
  socket(48, 147, .4); socket(48, 195, 1.3); rect(48, 151, 1, 1, LIGHT); rect(48, 192, 1, 1, LIGHT);
  path([[48, 199], [48, 202]], LIGHT, [1, 0]); socket(48, 206, 2.9); path([[48, 209], [48, 217]], LIGHT, [1, 0]);
  path([[39, 146], [44, 146]], WHITE); path([[52, 147], [57, 150]], LIGHT, [1, 0]);
  trace([[26, 171], [22, 171], [22, 144], [15, 144], [15, 168]], { phase: .13, base: 70, width: 10 });
  for (let i = 0; i < 3; i++) { rect(0, 168 + i * 2, 2, 1); rect(6, 168 + i * 2, 7, 1); rect(16, 168 + i * 2, 5, 1); }
  path([[3, 122], [3, 165]], WHITE); trace([[4, 121], [4, 146], [4, 167]], { phase: .76, base: 43 });
  path([[0, 139], [0, 217], [2, 219], [8, 219]], WHITE); path([[3, 174], [3, 188], [4, 188], [4, 214]], MID);
  trace([[14, 174], [14, 187]], { phase: .29, base: 81 });
  for (let i = 0; i < 5; i++) rect(10 + Math.max(0, 2 - i), 178 + i * 2, 6 + Math.min(i, 2), 1, WHITE);
  outline(10, 188, 8, 7, LIGHT); checker(11, 189, 6, 5, .6);
  path([[20, 189], [22, 189], [23, 191], [23, 193], [20, 193]], LIGHT); trace([[23, 193], [29, 193], [29, 204]], { phase: .24, base: 62 });
  dotGrid(8, 197, 16, 6, 2, 108, 0, true); rect(8, 196, 4, 1, WHITE); rect(19, 196, 4, 1, WHITE);
  outline(9, 205, 14, 4); dotGrid(10, 206, 12, 2, 2, 120, .2, true); ribbon(10, 210, 6, 9, 2, 1.9);
  socket(4, 215, 2.1); terminal(31, 209, 5, 3, true); path([[23, 205], [23, 209], [31, 209]], MID);
  trace([[36, 211], [40, 209], [40, 205], [44, 205]], { phase: .48, base: 68 });
  path([[0, 118], [0, 139]], WHITE); path([[0, 106], [0, 109]], WHITE);
  path([[3, 121], [5, 121], [5, 132]], LIGHT, [1, 0]);
  trace([[4, 135], [4, 155], [6, 155], [6, 163]], { phase: .4, base: 36, width: 10 });
  path([[7, 201], [6, 201], [6, 204]], LIGHT); path([[24, 201], [26, 201], [26, 203]], LIGHT);
  rect(12, 201, 9, 1, WHITE);
  path([[24, 219], [44, 219], [44, 215], [46, 215], [46, 218], [52, 218], [52, 219], [60, 219]]);
  rect(50, 215, 2, 2); rect(9, 218, 1, 2); rect(23, 218, 1, 2);

  // Lower bus and the routed checkerboard ground planes.
  for (let i = 0; i < 3; i++) trace([[104 + i * 2, 180], [104 + i * 2, 190 + i * 2], [91 + i * 2, 190 + i * 2], [91 + i * 2, 198]], { phase: .22 + i * .21, base: 57, width: 12 });
  for (let i = 0; i < 3; i++) rect(84 + i * 3, 198, 2, 1, LIGHT);
  rect(59, 199, 61, 1); rect(57, 204, 3, 3); rect(120, 204, 3, 2);
  outline(60, 201, 60, 10); rect(61, 202, 58, 8, BLACK); rect(60, 201, 60, 1); rect(60, 210, 60, 1);
  for (let i = 0; i < 18; i++) {
    const x = 63 + 3 * i;
    add(motion, (ctx, t) => {
      const brightness = 79 + 172 * wave(t * 2.25 - i * .5) ** 5;
      rectangle(ctx, x, 203, 1, 6, brightness);
      rectangle(ctx, x + 1, 205, 1, 1, brightness * .8);
      rectangle(ctx, x - 1, 207, 1, 1, brightness * .6);
    });
    rect(x - 1, 204, 3, 1, MID);
  }
  pins(66, 212, 25, 8, 2); rect(59, 197, 1, 1, MID); rect(117, 197, 1, 1, MID);
  trace([[123, 205], [136, 205]], { phase: .61, base: 69, width: 6 });
  trace([[136, 205], [155, 205]], { phase: .19, base: 61, width: 7, dots: 2 });
  path([[132, 219], [132, 191], [146, 191], [146, 200], [154, 200], [154, 202]], WHITE);
  checker(133, 192, 21, 27, 2.4, (x, y) => (x < 13 || y >= 10) && !(x > 3 && y > 10 && y < 16));
  terminal(137, 203, 5, 2, true); path([[141, 206], [146, 206], [148, 208], [155, 208]], MID, [1, 0]);
  path([[155, 219], [155, 210], [158, 210]], WHITE); path([[158, 219], [158, 214]], LIGHT);
  checker(159, 204, 13, 15, 4, (x, y) => x + y > 3); checker(166, 184, 6, 22, .9);
  outline(155, 205, 5, 7, LIGHT); rect(156, 206, 3, 5, DARK);
  rect(157, 203, 2, 1); rect(157, 199, 2, 1, LIGHT); path([[159, 201], [165, 201], [170, 196], [170, 184], [174, 182]], WHITE);
  for (let i = 0; i < 3; i++) trace([[145 + i * 3, 177], [155 + i * 3, 177], [155 + i * 3, 182], [155 + i * 3, 199]], { phase: .18 + i * .14, base: 65, width: 10 });
  trace([[154, 175], [163, 175], [169, 170], [169, 163]], { phase: .38, base: 68 });
  trace([[150, 173], [163, 173], [168, 168]], { phase: .69, base: 50 });

  // Bottom-right processor, auxiliary ports, traces, and edge pins.
  path([[171, 156], [171, 172], [174, 172], [174, 179]], LIGHT); pins(170, 160, 4, 5, 2, false); rect(171, 157, 3, 1);
  path([[182, 178], [182, 167], [184, 165], [187, 165], [189, 167], [189, 179]]); path([[184, 169], [184, 175], [187, 178]], WHITE, [1, 0]);
  rect(182, 180, 8, 1); rect(191, 179, 8, 1, LIGHT);
  for (let i = 0; i < 3; i++) {
    const x = 198 + 5 * i;
    outline(x, 164, 4, 15, WHITE); rect(x + 1, 166, 2, 11, MID);
    trace([[x + 1, 156], [x + 1, 162]], { phase: i * .31, base: 52, width: 5 });
  }
  for (let i = 0; i < 7; i++) { rect(192, 165 + i * 2, 5, 1, LIGHT); rect(212, 165 + i * 2, 4, 1, WHITE); }
  trace([[207, 162], [207, 159], [210, 156], [216, 156]], { phase: .2, base: 60 });
  path([[174, 219], [174, 184], [177, 182], [190, 182], [190, 180], [199, 180], [199, 184], [219, 184], [219, 219], [174, 219]], WHITE);
  outline(176, 184, 10, 34, MID); pins(177, 185, 12, 4, 2, false, LIGHT); rect(185, 184, 1, 31, WHITE);
  outline(186, 184, 17, 27, WHITE); outline(187, 186, 15, 23, LIGHT); rect(188, 187, 13, 21, BLACK);
  for (let i = 0; i < 6; i++) {
    rect(190, 188 + i * 3, 3 + (i % 3), 1, i % 2 ? MID : LIGHT);
    add(motion, (ctx, t) => {
      const value = 30 + 211 * wave(t * 1.84 + i * 1.13) ** 5;
      rectangle(ctx, 195, 188 + i * 3, 4 - (i % 2), 1, value);
    });
  }
  pins(187, 181, 7, 2, 2); pins(187, 212, 8, 4, 2); pins(184, 188, 9, 2, 2, false);
  outline(204, 192, 7, 8); outline(212, 192, 7, 8); terminal(206, 194, 3); terminal(214, 194, 3);
  rect(204, 190, 14, 1); rect(204, 201, 15, 1); dotGrid(205, 203, 14, 7, 2, 92, 1.4, true);
  pins(204, 210, 8, 3, 2); rect(214, 211, 5, 1, LIGHT); rect(175, 216, 39, 2, MID); pins(176, 217, 20, 1, 2, true, LIGHT);
  terminal(213, 214, 5, 2.6, true); rect(219, 211, 1, 8, WHITE); rect(218, 216, 1, 2, DARK);
  path([[119, 219], [130, 219]]); path([[159, 219], [172, 219]]); path([[0, 217], [0, 219], [8, 219]], WHITE);

  // Secondary surface routes and plated contacts follow the contours of
  // the existing components and preserve open space around the fan-out.

  // Top-left socket, ground plane, and the small resistor array.
  path([[1, 3], [1, 13]], LIGHT); rect(11, 3, 1, 10, LIGHT);
  path([[3, 17], [3, 27], [5, 29]], MID); path([[12, 18], [12, 28], [15, 31]], LIGHT, [1, 0]);
  pins(24, 5, 7, 1, 2, true, LIGHT);
  path([[26, 19], [29, 19], [29, 20], [33, 20], [33, 19], [35, 19]], MID);
  path([[15, 34], [17, 34], [17, 35], [22, 35]], LIGHT);
  for (let i = 0; i < 5; i++) {
    const x = 31 + 3 * i;
    rect(x, 36, 2, 1, LIGHT); rect(x, 37, 1, 2, i % 2 ? 115 : 210); rect(x, 39, 2, 1, LIGHT);
  }
  path([[48, 1], [48, 10], [49, 11], [52, 11]], LIGHT, [1, 0]);
  path([[54, 16], [57, 16], [57, 22], [60, 22]], LIGHT, [1, 0]);
  path([[52, 25], [52, 23], [60, 23]], MID);
  path([[52, 33], [54, 35], [58, 35], [60, 33]], LIGHT);
  pins(51, 40, 5, 1, 2, false, LIGHT);
  path([[54, 37], [59, 37], [60, 38], [64, 38]], MID, [1, 0]);
  path([[45, 44], [45, 48], [47, 48]], MID, [1, 0]);
  trace([[2, 41], [2, 33], [4, 31]], { base: 70, phase: .2, width: 7 });
  const leftBranch = trace([[9, 42], [16, 42], [18, 44], [18, 46]], { base: 62, phase: .57, width: 10 });
  via(9, 42, leftBranch(9, 42));

  // Top microprocessor escape routing and miniature memory contacts.
  const cpuBranches = [
    [[115, 3], [115, 8], [118, 8], [118, 11], [121, 11]],
    [[119, 3], [119, 6], [122, 6], [122, 9], [125, 9]],
    [[143, 4], [143, 7], [146, 7], [146, 10], [150, 10]],
    [[146, 3], [146, 5], [149, 5], [149, 8], [153, 8]],
  ];
  cpuBranches.forEach((route, i) => trace(route, { base: 118, phase: .2 * i, width: 6, speed: .25 }));
  for (const x of [114, 120, 124, 141, 145, 151]) {
    rect(x, 11, 1, 1, WHITE); rect(x, 13, 1, 1, WHITE);
  }
  outline(123, 0, 5, 4, LIGHT); rect(124, 1, 1, 2, DARK); rect(126, 1, 1, 2, LIGHT);
  outline(139, 0, 5, 4, LIGHT); rect(140, 1, 1, 2, DARK); rect(142, 1, 1, 2, LIGHT);
  pins(115, 12, 4, 1, 2, false, MID); pins(152, 12, 3, 1, 2, false, MID);
  path([[124, 21], [127, 21], [127, 27]], MID);
  path([[140, 21], [143, 21], [143, 27]], MID);
  trace([[117, 42], [117, 53], [117, 67], [115, 69]], { base: 60, phase: .65, dots: 2, width: 18 });
  trace([[119, 44], [119, 67]], { base: 54, phase: .34, dots: 2, width: 12 });
  path([[112, 43], [112, 36], [109, 33]], MID, [1, 0]);
  rect(106, 42, 4, 1, MID); rect(111, 42, 1, 1, LIGHT);

  // Connector bank and bent channels around the radial component.
  path([[157, 0], [157, 6]], LIGHT, [1, 0]); path([[175, 0], [175, 6]], LIGHT, [1, 0]);
  path([[160, 7], [173, 7]], MID, [1, 0]);
  for (let y = 10; y <= 21; y += 3) {
    rect(163, y, 1, 2, DARK); rect(170, y, 1, 2, MID);
  }
  path([[158, 27], [158, 30], [160, 32], [162, 32]], MID);
  path([[175, 27], [175, 30], [173, 32], [171, 32]], MID);
  path([[156, 44], [156, 40], [160, 37]], LIGHT, [1, 0]);
  path([[177, 40], [181, 44], [181, 46]], LIGHT, [1, 0]);
  path([[153, 55], [153, 59], [157, 63]], MID, [1, 0]);
  path([[181, 55], [181, 59], [177, 63]], MID, [1, 0]);
  const radialOutput = trace([[182, 47], [186, 47], [190, 51], [190, 59], [193, 62], [193, 66]], { base: 68, peak: 235, dots: 2, phase: .15, speed: .2, width: 10 });
  via(193, 66, radialOutput(193, 66));
  trace([[177, 64], [177, 72], [174, 75], [169, 75]], { base: 44, dots: 2, phase: .37, width: 10 });
  path([[180, 76], [182, 76], [182, 74], [195, 74], [195, 76], [198, 76]], MID);
  dotGrid(181, 79, 17, 1, 2, 121, 1.3, true);
  pins(184, 66, 5, 2, 2, true, MID);
  path([[183, 68], [187, 68], [187, 70], [192, 70], [192, 68], [196, 68]], LIGHT, [1, 0]);
  path([[185, 18], [185, 26], [187, 28]], DARK, [1, 0]);
  for (let i = 0; i < 5; i++) rect(186 + i * 3, 19, 1, 1, LIGHT);
  path([[202, 20], [205, 20], [205, 23], [208, 23]], MID);
  outline(211, 20, 3, 3, LIGHT);
  pins(204, 39, 3, 1, 2, true, MID);
  path([[204, 42], [210, 42], [210, 40], [212, 40]], LIGHT);

  // Breakout near the mid-left ICs. Paired conductors run beside their pins.
  path([[51, 90], [53, 90], [53, 98], [51, 98]], MID);
  path([[90, 90], [88, 90], [88, 98], [90, 98]], MID);
  path([[51, 101], [53, 101], [53, 109], [51, 109]], MID);
  path([[90, 101], [88, 101], [88, 109], [90, 109]], MID);
  for (let i = 0; i < 6; i++) {
    const x = 59 + 5 * i;
    trace([[x, 113], [x, 131], [x - 5, 136]], { phase: .1 + i * .13, speed: .19, dots: 2, base: 76, peak: 202, width: 12 });
  }
  path([[45, 69], [48, 69], [50, 71], [50, 76]], MID);
  trace([[50, 76], [55, 76], [57, 79], [57, 83]], { base: 40, phase: .33, width: 9 });
  path([[22, 73], [22, 80], [24, 82], [26, 82]], MID, [1, 0]);
  trace([[24, 84], [24, 88], [26, 90], [29, 90]], { base: 53, phase: .48, width: 9 });
  path([[4, 96], [6, 96], [6, 94]], LIGHT); path([[7, 102], [7, 110], [9, 112]], MID);
  path([[3, 125], [6, 125], [6, 131]], LIGHT, [1, 0]);
  path([[14, 122], [16, 122], [16, 126], [19, 126]], MID);
  path([[22, 130], [26, 130], [26, 134], [29, 134]], MID);
  for (let i = 0; i < 3; i++) rect(26, 100 + i * 3, 1, 1, LIGHT);
  for (let i = 0; i < 3; i++) rect(46, 101 + i * 2, 1, 1, MID);
  path([[48, 129], [48, 136], [50, 138]], MID);
  path([[49, 141], [51, 141], [53, 143], [57, 143]], LIGHT, [1, 0]);

  // Plated pads and a small stepped branch bordering the memory array.
  const monitor = trace([[76, 144], [76, 151], [74, 153], [74, 161], [76, 163], [79, 163], [79, 172]], { base: 54, phase: .48, width: 14 });
  via(76, 144, monitor(76, 144)); via(79, 172, monitor(79, 172));
  path([[69, 145], [72, 145], [72, 149], [71, 150]], MID);
  path([[73, 188], [76, 185], [76, 179]], MID, [1, 0]);
  path([[72, 194], [78, 194], [80, 191], [80, 187]], DARK);
  trace([[64, 195], [69, 195], [70, 198]], { base: 48, phase: .72, width: 6 });
  path([[6, 150], [7, 150], [7, 155], [9, 157], [11, 157]], MID);
  path([[8, 165], [8, 168]], WHITE, [1, 0]);
  rect(24, 166, 1, 2, LIGHT); rect(24, 174, 1, 2, LIGHT);
  path([[8, 177], [8, 186]], LIGHT, [1, 0]); rect(10, 187, 6, 1, LIGHT);
  path([[5, 197], [5, 200], [8, 200]], MID, [1, 0]);
  path([[25, 195], [26, 195], [28, 197], [28, 203]], LIGHT, [1, 0]);
  path([[34, 206], [34, 204], [38, 204], [39, 202]], MID);
  path([[53, 205], [55, 205], [56, 203]], LIGHT, [1, 0]);

  // Return lanes below the fan-out feed a small separate test point.
  const returnRail = trace([[111, 180], [111, 186], [114, 189], [124, 189], [127, 192], [127, 198], [125, 200]], { base: 55, phase: .49, speed: .24, width: 15 });
  via(125, 200, returnRail(125, 200));
  trace([[114, 180], [114, 185], [117, 187], [126, 187], [130, 191]], { base: 41, phase: .61, width: 10 });
  path([[120, 177], [120, 179], [122, 181], [129, 181], [130, 182]], MID, [1, 0]);
  dotGrid(132, 180, 14, 5, 3, 48, 2.1, true);
  path([[149, 183], [149, 189], [151, 191], [153, 191]], MID, [1, 0]);
  path([[148, 193], [150, 195], [154, 195]], LIGHT, [1, 0]);
  pins(150, 198, 3, 1, 2, true, LIGHT);
  path([[135, 192], [145, 192]], MID, [1, 0]);
  path([[159, 194], [162, 194], [164, 196], [164, 201]], MID);
  path([[151, 212], [151, 216], [153, 218]], LIGHT, [1, 0]);

  // Fine parallel runs alongside the right-hand tower and edge connectors.
  for (let i = 0; i < 3; i++) {
    const x = 158 + i * 3;
    trace([[x, 88 + i * 2], [x, 100 + i * 2], [x + 2, 102 + i * 2], [x + 2, 122]], { base: 51, phase: .32 + .12 * i, width: 16 });
  }
  path([[172, 94], [172, 130], [173, 132]], MID, [1, 0]);
  path([[202, 95], [202, 136]], LIGHT, [1, 0]);
  for (let i = 0; i < 5; i++) {
    rect(177 + 5 * i, 90, 2, 1, MID);
    rect(177 + 5 * i, 135, 2, 1, MID);
  }
  path([[175, 136], [177, 136], [177, 138]], MID);
  path([[198, 136], [200, 136], [200, 138]], MID);
  path([[180, 137], [195, 137]], MID, [1, 0]);
  path([[180, 149], [192, 149]], MID, [1, 0]);
  trace([[184, 155], [184, 161], [187, 164]], { base: 43, phase: .36, width: 8 });
  trace([[188, 155], [188, 159], [192, 163]], { base: 48, phase: .59, width: 8 });
  path([[202, 129], [202, 134], [204, 136]], MID);
  path([[207, 139], [207, 136], [210, 136]], MID);
  rect(205, 127, 2, 1, LIGHT); rect(206, 128, 1, 2, MID);
  path([[214, 46], [217, 46], [217, 49]], WHITE);
  path([[213, 55], [211, 55], [211, 58], [217, 58]], LIGHT);
  path([[216, 78], [218, 78]], MID); rect(215, 112, 1, 3, LIGHT);
  trace([[205, 112], [205, 116], [207, 118]], { base: 49, phase: .64, width: 6 });

  // Lower-right microcontroller: extra contact fingers and status registers.
  path([[175, 180], [175, 176], [178, 173], [178, 167]], LIGHT, [1, 0]);
  path([[177, 161], [177, 164]], MID); rect(176, 158, 3, 1, LIGHT);
  path([[190, 179], [190, 175], [191, 174], [191, 168]], MID);
  for (let i = 0; i < 7; i++) {
    rect(177, 186 + i * 3, 1, 1, WHITE);
    rect(182, 185 + i * 3, 2, 1, MID);
  }
  path([[188, 208], [200, 208]], MID, [1, 0]);
  pins(204, 186, 7, 2, 2, true, LIGHT);
  path([[205, 188], [218, 188]], MID, [1, 0]);
  path([[205, 213], [209, 213], [209, 215]], LIGHT);
  dotGrid(177, 215, 7, 1, 2, 105, 1.6, true);
  path([[172, 215], [172, 206]], MID, [1, 0]);

  // Draw static copper once. Only the emissive layer changes on each frame.
  const staticLayer = document.createElement('canvas');
  staticLayer.width = staticLayer.height = BOARD_SIZE;
  const source = staticLayer.getContext('2d', { alpha: false });
  source.fillStyle = '#000';
  source.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);
  for (const draw of art) draw(source);

  return function render(canvas, time = 0) {
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(staticLayer, 0, 0);
    for (const draw of motion) draw(ctx, time);
    for (const draw of overlay) draw(ctx, time);
  };
}

// Keep the complete square artwork at its original proportions, then route
// narrower auxiliary conductors into any extra space on rectangular screens.
function createCircuitBackdrop(canvas) {
  const core = document.createElement('canvas');
  core.width = core.height = BOARD_SIZE;
  const renderCore = createCircuitBoard();
  let originX = 0;
  let originY = 0;
  let extensions = [];
  const substrate = document.createElement('canvas');

  function buildWing(thickness, length, map, seed) {
    const stationary = [];
    const channels = [];
    const animated = [];
    const random = (i) => fract(Math.sin(i * 127.1 + seed * 79.3) * 43758.5453);

    function inside(u, v) {
      return u >= 0 && u < thickness && v >= 0 && v < length;
    }

    function point(u, v, value) {
      if (inside(u, v)) stationary.push([...map(u, v), clamp(value)]);
    }

    function light(u, v, phase, base = 35, strength = 115, rate = 1.55) {
      if (inside(u, v)) animated.push({ position: map(u, v), phase, base, strength, rate });
    }

    function rectangle(u, v, w, h, shade) {
      for (let y = v; y < v + h; y++) {
        for (let x = u; x < u + w; x++) point(x, y, shade);
      }
    }

    function outline(u, v, w, h, shade = 198) {
      rectangle(u, v, w, 1, shade);
      rectangle(u, v + h - 1, w, 1, shade);
      rectangle(u, v + 1, 1, h - 2, shade);
      rectangle(u + w - 1, v + 1, 1, h - 2, shade);
    }

    function line(points, phase, { dotted = false, base = 58, peak = 222, width = 14, speed = .18 } = {}) {
      const path = [];
      for (let i = 1; i < points.length; i++) {
        const [x, y] = points[i - 1];
        const [endX, endY] = points[i];
        const steps = Math.max(Math.abs(endX - x), Math.abs(endY - y));
        for (let step = i === 1 ? 0 : 1; step <= steps; step++) {
          const fraction = steps ? step / steps : 0;
          const u = Math.round(x + (endX - x) * fraction);
          const v = Math.round(y + (endY - y) * fraction);
          if (inside(u, v)) path.push(map(u, v));
        }
      }
      if (path.length) channels.push({ path, phase, dotted, base, peak, width, speed });
    }

    function contact(u, v, phase = 0) {
      point(u - 1, v, 175); point(u + 1, v, 175);
      point(u, v - 1, 175); point(u, v + 1, 175);
      light(u, v, phase * Math.PI * 2, 18, 187, 1.8);
    }

    function pinStrip(u, v, w, h) {
      for (let i = 0; i < h; i += 2) {
        rectangle(u - 3, v + i, 3, 1, 202);
        rectangle(u + w, v + i, 3, 1, 202);
      }
    }

    function dotMatrix(u, v, w, h, step, phase) {
      for (let y = 0; y < h; y += step) {
        for (let x = 0; x < w; x += step) {
          light(u + x, v + y, phase - x * .12 - y * .25, 40, 105);
        }
      }
    }

    function perimeter(cx, cy, radius, shade, dotted = false) {
      const seen = new Set();
      for (let a = 0; a < 360; a += 2) {
        if (dotted && Math.floor(a / 11) % 2) continue;
        const angle = a * Math.PI / 180;
        const u = Math.round(cx + Math.cos(angle) * radius);
        const v = Math.round(cy + Math.sin(angle) * radius);
        const key = u + ',' + v;
        if (!seen.has(key)) point(u, v, shade);
        seen.add(key);
      }
    }

    const kinds = ['controller', 'ribbon', 'ground', 'matrix', 'radial', 'connector'];
    function component(kind, u, v, w, h, key) {
      const phase = random(key + 80);
      const middle = v + Math.floor(h / 2);
      // Very narrow regions receive miniature sockets instead of squeezed
      // versions of the larger components.
      if (w < 11 || h < 10) kind = 'connector';

      if (kind === 'radial') {
        const radius = Math.min(11, Math.floor(Math.min(w, h) / 2) - 1);
        const cx = u + Math.floor(w / 2);
        const cy = middle;
        perimeter(cx, cy, radius, 218);
        perimeter(cx, cy, radius - 2, 133, true);
        for (let spoke = 0; spoke < 8; spoke++) {
          const angle = spoke * Math.PI / 4;
          const end = [cx + Math.round((radius - 3) * Math.cos(angle)), cy + Math.round((radius - 3) * Math.sin(angle))];
          line([[cx, cy], end], phase + spoke * .125, { base: 60, peak: 190, width: 6, speed: .23 });
        }
        rectangle(u - 2, middle - 1, 3, 3, 174);
        rectangle(u + w - 1, middle - 1, 3, 3, 174);
        contact(cx, cy, phase);
        for (let i = 0; i < 4; i++) {
          point(cx - 3 + i * 2, cy - radius - 2, 188);
          point(cx - 3 + i * 2, cy + radius + 2, 188);
        }
        return;
      }

      if (kind === 'ground') {
        const notch = Math.max(3, Math.floor(w * .3));
        const lower = v + h - 1;
        const right = u + w - 1;
        rectangle(u, v, w - notch, 1, 215);
        rectangle(u, v, 1, h, 215);
        rectangle(u, lower, w, 1, 215);
        rectangle(right, v + notch, 1, h - notch, 215);
        rectangle(right - notch, v + notch, notch, 1, 215);
        rectangle(right - notch, v, 1, notch, 215);
        for (let y = 2; y < h - 1; y++) {
          for (let x = 2; x < w - 1; x++) {
            if ((x + y) % 2 || (x >= w - notch - 1 && y < notch + 1)) continue;
            light(u + x, v + y, phase * 6 - x * .08 - y * .16, 43, 138, 1.05);
          }
        }
        // A clear channel through the checkerboard ends in a plated pad.
        rectangle(u - 2, middle, 3, 1, 170);
        rectangle(right, middle, 4, 1, 170);
        return;
      }

      outline(u, v, w, h, 218);
      if (w > 12 && h > 12) outline(u + 1, v + 1, w - 2, h - 2, 72);
      pinStrip(u, v + 2, w, Math.max(1, h - 3));

      if (kind === 'ribbon') {
        for (let x = 3; x < w - 2; x += 2) {
          rectangle(u + x, v + 2, 1, 2, 208);
          line([[u + x, v + 4], [u + x, v + h - 5]], phase + x * .022,
            { base: 68, peak: 244, width: 12, speed: .23 });
          rectangle(u + x, v + h - 4, 1, 2, 208);
        }
        rectangle(u + 2, v + 2, w - 4, 1, 169);
        rectangle(u + 2, v + h - 3, w - 4, 1, 169);
      } else if (kind === 'matrix') {
        dotMatrix(u + 3, v + 3, w - 5, h - 5, 2, phase * 6);
        const cols = w >= 15 ? 2 : 1;
        const rows = h >= 20 ? 3 : 2;
        for (let row = 0; row < rows; row++) {
          for (let col = 0; col < cols; col++) {
            const cx = u + Math.round((col + 1) * w / (cols + 1));
            const cy = v + Math.round((row + 1) * h / (rows + 1));
            const cellPhase = phase * 6 + row * 1.5 + col * 2.1;
            for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
              light(cx + dx, cy + dy, cellPhase, 83, 161, 2.1);
            }
            point(cx, cy, 8);
          }
        }
      } else if (kind === 'controller') {
        for (let x = 3; x < w - 2; x += 2) {
          rectangle(u + x, v - 2, 1, 2, 198);
          rectangle(u + x, v + h, 1, 2, 198);
        }
        dotMatrix(u + 3, v + 4, w - 6, Math.max(1, h - 6), 3, phase * 6);
        rectangle(u + 3, v + 2, Math.max(2, w - 6), 1, 180);
        for (let y = 5; y < h - 3; y += 4) {
          rectangle(u + 3, v + y, Math.max(2, Math.floor(w * .35)), 1, 86);
          const end = u + w - 3;
          const start = Math.max(u + 4, end - 3);
          line([[start, v + y], [end, v + y]], phase + y * .07, { base: 48, peak: 210, width: 4, speed: .22 });
        }
      } else {
        for (let x = 2; x < w - 1; x += 2) {
          for (let y = 2; y < h - 1; y += 3) {
            light(u + x, v + y, phase * 6 - x * .22 + y * .3, 55, 152);
          }
          rectangle(u + x, v - 2, 1, 2, 188);
          rectangle(u + x, v + h, 1, 2, 188);
        }
      }
    }

    if (!thickness) return { stationary, channels, animated };

    if (thickness < 18) {
      // Narrow perimeter bands carry irregular dense little connector
      // groups rather than stretching the larger component shapes.
      for (let v = 2, group = 0; v < length - 3; group++) {
        const count = 2 + Math.floor(random(group) * 4);
        for (let lane = 0; lane < count; lane++) {
          const start = v + lane * 2;
          if (start >= length) break;
          const bend = Math.max(1, thickness - 3 - lane % 3);
          const shift = lane % 2;
          line([[0, start], [bend, start], [thickness - 1, start + shift]],
            random(group * 4 + lane), { dotted: lane === count - 1, base: 73, width: 6 });
          point(0, start, 170);
          point(thickness - 1, start + shift, 150);
        }
        v += count * 2 + 4 + Math.floor(random(group + 17) * 5);
      }
      return { stationary, channels, animated };
    }

    // Divide the available surface into irregular packages and route the
    // gaps between them. The same motif vocabulary as the core is used at
    // the same raster scale, including checkerboard planes and radial hubs.
    const columns = Math.max(1, Math.round(thickness / 42));
    const bandHeights = [36, 30, 41, 32, 38, 43];
    for (let band = 0, top = 0; top < length - 9; band++) {
      const height = Math.min(length - top, bandHeights[(band + seed) % bandHeights.length]);
      if (height < 11) break;
      const bottom = top + height - 1;
      const laneA = top + 2;
      const laneB = bottom - 2;

      // A continuous serpentine bus runs through each row. Branches break
      // out into the side modules, rather than repeating full-width rails.
      const bus = [[0, laneA]];
      let rail = laneA;
      for (let col = 0; col < columns; col++) {
        const start = Math.floor(col * thickness / columns);
        const end = Math.floor((col + 1) * thickness / columns) - 1;
        const bend = Math.max(start + 1, end - 5);
        const nextRail = laneA + ((col + band + seed) % 2) * 2;
        bus.push([bend, rail], [Math.min(end, bend + 2), nextRail], [end, nextRail]);
        rail = nextRail;
      }
      line(bus, random(band + 13), { base: 66, width: 22, peak: 232, speed: .135 });

      let returnRail = laneB;
      const lowerBus = [[0, returnRail]];
      for (let col = 0; col < columns; col++) {
        const start = Math.floor(col * thickness / columns);
        const end = Math.floor((col + 1) * thickness / columns) - 1;
        const bend = Math.min(end - 1, start + 4);
        const nextRail = laneB - ((col + band) % 2) * 2;
        lowerBus.push([bend, returnRail], [Math.min(end, bend + 2), nextRail], [end, nextRail]);
        returnRail = nextRail;
      }
      line(lowerBus, random(band + 32), { base: 65, dotted: band % 3 === 0, width: 14, peak: 209 });
      point(0, laneA, 211); point(0, laneB, 169);

      for (let col = 0; col < columns; col++) {
        const start = Math.floor(col * thickness / columns);
        const end = Math.floor((col + 1) * thickness / columns) - 1;
        const cellWidth = end - start + 1;
        const key = band * 11 + col * 3 + seed;
        const kind = kinds[(band * 5 + col * 3 + seed + Math.floor(random(key + 7) * 3)) % kinds.length];
        // A variety of silhouettes and aspect ratios prevents the side
        // circuitry from reading as rows of identical packages.
        const profiles = {
          controller: [20, 23],
          ribbon: [13, 23],
          ground: [21, 17],
          matrix: [15, 22],
          radial: [18, 18],
          connector: [24, 10],
        };
        const [nominalWidth, nominalHeight] = profiles[kind];
        const w = Math.min(cellWidth - 9, nominalWidth - 2 + Math.floor(random(key) * 6));
        const h = Math.min(height - 11, nominalHeight - 2 + Math.floor(random(key + 19) * 6));
        if (w < 6 || h < 6) continue;
        const u = start + Math.max(4, Math.min(cellWidth - w - 4, Math.floor((cellWidth - w) / 2) + Math.floor(random(key + 22) * 3) - 1));
        const v = top + Math.max(6, Math.min(height - h - 5, Math.floor((height - h) / 2) + Math.floor(random(key + 25) * 3) - 1));
        const middle = v + Math.floor(h / 2);
        component(kind, u, v, w, h, key);

        // Feed contacts through two distinct bent traces, with the tips
        // travelling through both straight and diagonal portions.
        const entry = top + 7 + (key % 3);
        const bendLeft = Math.max(start, u - 5);
        const bendRight = Math.min(end, u + w + 4);
        line([[start, entry], [bendLeft, entry], [bendLeft, middle - 2], [u - 1, middle - 2]],
          random(key + 44), { base: 61, width: 14 });
        line([[u + w, middle + 2], [bendRight, middle + 2], [bendRight, bottom - 7], [end, bottom - 7]],
          random(key + 64), { base: 64, width: 14, dotted: key % 4 === 0 });
        if (u - start >= 6) {
          line([[start + 1, top + 4], [u - 5, top + 4], [u - 5, v - 1], [u - 2, v - 1]],
            random(key + 37), { base: 47, dotted: true, width: 11 });
          contact(u - 5, middle - 2, random(key + 3));
        }
        if (end - u - w >= 5) {
          contact(u + w + 3, middle + 2, random(key + 25));
          line([[u + w + 3, middle + 2], [u + w + 3, top + 5], [end - 1, top + 5]],
            random(key + 9), { base: 53, width: 10, dotted: true });
        }

        // Small test points and pin headers occupy selected open corners.
        const cap = Math.min(end - 3, u + w + 2);
        if (height - h >= 15 && cellWidth > 17) {
          const y = bottom - 5;
          outline(cap - 3, y - 2, 5, 3, 168);
          light(cap - 1, y - 1, random(key + 11) * 6, 24, 160);
        }
        if (col > 0 && key % 2) {
          line([[start - 1, top + 5], [start - 1, middle - 4], [start + 1, middle - 2]],
            random(key + 70), { base: 66, width: 12 });
        }

        // Smaller resistors, dots and second-layer runs in the open pockets
        // give each bay the same fine pitch as the original central artwork.
        const near = Math.max(start + 1, u - 6);
        const far = Math.min(end - 1, u + w + 5);
        if (u - start > 7) {
          for (let j = 0; j < 3; j++) {
            point(near + j, v + 2, 139);
            point(near + j, v + 4, 139);
            light(near + j, v + 3, random(key + j + 15) * 6, 45, 135);
          }
          line([[near, v + 5], [near, v + h - 4], [u - 2, v + h - 2]],
            random(key + 73), { dotted: true, base: 48, peak: 178, width: 10 });
        }
        if (end - u - w > 6) {
          for (let j = 0; j < 4; j++) {
            point(far, v + 2 + j * 2, 150);
            point(far + 1, v + 2 + j * 2, 100);
          }
          line([[far + 1, v + 10], [far + 1, v + h - 2], [end, v + h]],
            random(key + 76), { base: 47, peak: 177, width: 10, dotted: key % 3 === 0 });
        }
        const air = bottom - (v + h);
        if (air >= 6 && w > 11) {
          dotMatrix(u + 2, v + h + 3, Math.max(3, w - 4), 1, 2, random(key + 30) * 6);
          if (key % 3 === 1) {
            line([[u + 2, v + h + 4], [u + w - 3, v + h + 4], [u + w - 1, bottom - 1]],
              random(key + 54), { base: 64, peak: 190, width: 9 });
          }
        }
      }

      // Edge contacts connect adjoining bays without an enclosing grid.
      if (band % 2 === 0 && top > 0) {
        const x = Math.max(2, Math.floor(thickness * (.27 + random(band) * .45)));
        line([[x, top - 3], [x, top + 1], [x + 2, top + 3]], random(band + 67),
          { base: 78, width: 8 });
        contact(x + 2, top + 3, random(band + 41));
      }
      top += height;
    }

    // Staggered longitudinal spines run beside the primary square and
    // link neighboring packages, making the central and peripheral buses
    // read as parts of the same etched surface.
    if (thickness > 25) {
      const seamPorts = [9, 24, 37, 49, 64, 75, 92, 109, 128, 145, 162, 179, 197, 212];
      for (let i = 0; i < seamPorts.length; i++) {
        const v = Math.floor(seamPorts[i] * length / BOARD_SIZE);
        const next = Math.min(length - 1, v + 6 + (i % 4) * 2);
        const lane = 2 + i % 3;
        line([[0, v], [lane, v], [lane, next - 2], [lane + 2, next]],
          random(i + 100), { base: 70, peak: 219, width: 9, dotted: i % 3 === 0 });
        if (i % 4 === 1) contact(lane + 2, next, random(i + 47));
        point(0, v, 186);
      }
      const lane = thickness - 5;
      for (let v = 6, i = 0; v < length - 8; i++, v += 13 + i % 4 * 2) {
        line([[lane + 1, v], [lane - 1, v + 2], [lane - 1, v + 7], [lane - 3, v + 9]],
          random(i + 130), { base: 48, width: 9, dotted: i % 2 === 0 });
      }
    }
    // A broken external border and contact bank close the edge of the PCB.
    for (let v = 1; v < length - 1; v += 3) {
      point(thickness - 1, v, 184);
      if (v % 9 === 1) {
        point(thickness - 2, v, 133);
        point(thickness - 3, v, 132);
      }
    }
    return { stationary, channels, animated };
  }

  function resize() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    // A small margin around the original board keeps all four edges legible.
    // The shorter viewport dimension determines a uniform pixel scale.
    const scale = Math.min(width, height) / (BOARD_SIZE + 22);
    const rasterWidth = Math.max(BOARD_SIZE + 22, Math.round(width / scale));
    const rasterHeight = Math.max(BOARD_SIZE + 22, Math.round(height / scale));
    if (canvas.width === rasterWidth && canvas.height === rasterHeight && extensions.length) return;
    canvas.width = rasterWidth;
    canvas.height = rasterHeight;
    originX = Math.floor((rasterWidth - BOARD_SIZE) / 2);
    // On tall phone screens the square sits below the introduction, so
    // the artwork remains visible while the surrounding rails fill the top.
    const portraitPosition = height > width * 1.35 ? .76 : .5;
    originY = Math.floor((rasterHeight - BOARD_SIZE) * portraitPosition);
    extensions = [
      buildWing(originX, BOARD_SIZE, (u, v) => [originX - 1 - u, originY + v], 1),
      buildWing(rasterWidth - originX - BOARD_SIZE, BOARD_SIZE, (u, v) => [originX + BOARD_SIZE + u, originY + v], 2),
      buildWing(originY, rasterWidth, (u, v) => [v, originY - 1 - u], 3),
      buildWing(rasterHeight - originY - BOARD_SIZE, rasterWidth, (u, v) => [v, originY + BOARD_SIZE + u], 4),
    ];
    substrate.width = rasterWidth;
    substrate.height = rasterHeight;
    const layer = substrate.getContext('2d', { alpha: false });
    layer.fillStyle = '#000';
    layer.fillRect(0, 0, rasterWidth, rasterHeight);
    for (const { stationary } of extensions) {
      for (const [x, y, value] of stationary) {
        layer.fillStyle = shades[value];
        layer.fillRect(x, y, 1, 1);
      }
    }
  }

  function render(target, time) {
    const ctx = target.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(substrate, 0, 0);
    for (const { channels, animated } of extensions) {
      for (const { path, phase, dotted, base, peak, width, speed } of channels) {
        const span = path.length + width * 2;
        const head = fract(time * speed + phase) * span - width;
        for (let i = 0; i < path.length; i++) {
          if (dotted && i % 2) continue;
          const [x, y] = path[i];
          const tail = head - i;
          const spread = tail > 0 ? width : width * .34;
          const pulse = Math.exp(-(tail * tail) / (spread * spread));
          ctx.fillStyle = shades[clamp(base + (peak - base) * pulse)];
          ctx.fillRect(x, y, 1, 1);
        }
      }
      for (const { position: [x, y], phase, base, strength, rate } of animated) {
        const brightness = base + strength * wave(time * rate + phase) ** 3;
        ctx.fillStyle = shades[clamp(brightness)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
    renderCore(core, time);
    ctx.drawImage(core, originX, originY);
  }

  return { resize, render };
}

function mountCircuitBoard(canvas, { fillViewport = false } = {}) {
  if (!(canvas instanceof HTMLCanvasElement)) throw new TypeError('A canvas element is required.');
  canvas.width = canvas.height = BOARD_SIZE;
  const backdrop = fillViewport ? createCircuitBackdrop(canvas) : null;
  const render = backdrop ? backdrop.render : createCircuitBoard();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let visible = true;
  let frame = 0;
  let time = 0;
  let last = 0;
  let stopped = false;
  let paused = false;
  const canAnimate = () => visible && !document.hidden && !reducedMotion.matches && !stopped && !paused;

  function tick(now) {
    frame = 0;
    if (!canAnimate()) { last = 0; return; }
    if (last) time += Math.min((now - last) / 1000, .1);
    last = now;
    render(canvas, time);
    frame = requestAnimationFrame(tick);
  }

  function update() {
    if (canAnimate()) {
      if (!frame) { last = 0; frame = requestAnimationFrame(tick); }
    } else {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    }
  }

  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    update();
  });
  observer.observe(canvas);
  const resizeObserver = backdrop ? new ResizeObserver(() => {
    backdrop.resize();
    render(canvas, time);
  }) : null;
  if (backdrop) {
    backdrop.resize();
    resizeObserver.observe(canvas);
  }
  reducedMotion.addEventListener('change', update);
  document.addEventListener('visibilitychange', update);
  render(canvas, 0);
  update();

  return {
    renderAt(seconds) { render(canvas, seconds); },
    setPaused(value) {
      paused = Boolean(value);
      update();
    },
    destroy() {
      stopped = true;
      update();
      observer.disconnect();
      resizeObserver?.disconnect();
      reducedMotion.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', update);
    },
  };
}

window.CircuitBoard = Object.freeze({ BOARD_SIZE, createCircuitBoard, mountCircuitBoard });
})();
