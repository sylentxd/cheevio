/* Cheevio: share.js
   A picture to share (1200 × 630, the size link previews use): the player, four numbers and one
   highlight, drawn on a canvas. Shown in a dialog with "Download" and "Copy". app.js decides what
   goes on it (a player's overview or their year in review).

   cheevio.share.show({
     kicker: "Steam achievements",              // under the name
     name, avatar, level, levelColour,          // the player
     score: { value, rank, colour, icon } | null,   // the Hunt Score pill, drawn in place of the kicker
     stats: [["1,234", "Achievements", colour?], …],   // up to four; colour: "#hex" or ["#from", "#to"]
     highlight: { label, title, subtitle, value, colour, image } | null,
     playtime: { total: "1,234 h", perfect: "321 h", share: "26%", fraction: 0.26 } | null,   // when no highlight
     filename: "cheevio-name.png",
   }) */

(() => {
  "use strict";
  const { make } = window.cheevio;

  const WIDTH = 1200;
  const HEIGHT = 630;
  const PAD = 64;
  const FONT = '"Geom", system-ui, "Segoe UI", Helvetica, Arial, sans-serif';
  const PERFECT_FILL = ["#aa0030", "#ff5c86"];   // --perfect-gradient in css/styles.css
  const COLOURS = { bg: "#000000", panel: "#0a0a0a", line: "#1f1f1f", text: "#f2f2f2", soft: "#a8a8a8", muted: "#6b6b6b", brand: "#aa0030" };

  /**
   * A picture for the canvas that never stops it being exported; null if it can't be had.
   * It is downloaded afresh (not from the browser's cache: a copy cached from the page's own <img>
   * may lack the CORS header Steam sends, and would then be refused) and drawn from a local blob.
   */
  async function loadImage(src) {
    if (!src) return null;
    let url = "";
    try {
      const response = await fetch(src, { mode: "cors", cache: "no-store", credentials: "omit" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      url = URL.createObjectURL(await response.blob());
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    } catch (error) {
      console.warn(`Cheevio: couldn't load ${src} for the share image`, error);
      return null;
    } finally {
      // The decoded picture stays usable after its address is let go.
      if (url) setTimeout(() => URL.revokeObjectURL(url), 0);
    }
  }

  /** `text` cut to fit `width`, with "…" when it had to be cut. */
  function fit(ctx, text, width) {
    text = String(text ?? "");
    if (ctx.measureText(text).width <= width) return text;
    while (text && ctx.measureText(`${text}…`).width > width) text = text.slice(0, -1);
    return `${text.trimEnd()}…`;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) return ctx.roundRect(x, y, w, h, r);
    // Older browsers (Safari before 16, Firefox before 112) have no roundRect: draw the corners.
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /** An image drawn into a rounded box, cropped to fill it. */
  function drawCover(ctx, image, x, y, w, h, r) {
    ctx.save();
    roundRect(ctx, x, y, w, h, r);
    ctx.clip();
    ctx.fillStyle = "#111";
    ctx.fillRect(x, y, w, h);
    if (image) {
      const scale = Math.max(w / image.width, h / image.height);
      const iw = image.width * scale;
      const ih = image.height * scale;
      ctx.drawImage(image, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
    }
    ctx.restore();
  }

  /** A fill for text at x, `width` wide: a plain colour, or a left-to-right gradient for ["#from", "#to"]. */
  function paint(ctx, colour, x, width) {
    if (!Array.isArray(colour)) return colour;
    const gradient = ctx.createLinearGradient(x, 0, x + Math.max(1, width), 0);
    colour.forEach((stop, i) => gradient.addColorStop(i / (colour.length - 1), stop));
    return gradient;
  }

  /** The Hunt Score pill under the name, like the page's: [claws] XII | Rank  123,456 Hunt Score. */
  function drawScorePill(ctx, { value, rank, numeral = "", colour }, icon, x, y, maxWidth) {
    const h = 44;
    const padX = 18;
    const iconH = icon ? 22 : 0;   // the claw marks: wider than tall
    const iconSize = icon ? Math.round(iconH * (icon.naturalWidth / icon.naturalHeight || 1)) : 0;
    const gapIcon = icon ? 10 : 0;
    ctx.font = `400 13px ${FONT}`;   // small and raised, like a ™
    const numeralW = numeral ? ctx.measureText(numeral).width + 4 : 0;
    ctx.font = `400 21px ${FONT}`;
    const dividerW = numeral ? ctx.measureText("|  ").width + 10 : 0;
    ctx.font = `600 23px ${FONT}`;
    const rankW = ctx.measureText(rank).width;
    const valueW = ctx.measureText(value).width;
    ctx.font = `400 21px ${FONT}`;
    const unit = " Hunt Score";
    const unitW = ctx.measureText(unit).width;
    const gapValue = 16;
    const width = Math.min(maxWidth, padX + iconSize + gapIcon + numeralW + dividerW + rankW + gapValue + valueW + unitW + padX);

    roundRect(ctx, x, y, width, h, h / 2);
    ctx.save();
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 3;
    ctx.strokeStyle = colour;
    ctx.stroke();

    let cx = x + padX;
    const baseline = y + h / 2 + 8;
    if (icon) {
      ctx.drawImage(icon, cx, y + (h - iconH) / 2, iconSize, iconH);
      cx += iconSize + gapIcon;
    }
    if (numeral) {
      ctx.font = `400 13px ${FONT}`;
      ctx.fillStyle = colour;
      ctx.fillText(numeral, cx, baseline - 11);
      cx += numeralW + 10;
      ctx.font = `400 21px ${FONT}`;
      ctx.globalAlpha = 0.55;
      ctx.fillText("|", cx, baseline - 1);
      ctx.globalAlpha = 1;
      cx += dividerW - 10;
    }
    ctx.font = `600 23px ${FONT}`;
    ctx.fillStyle = colour;
    ctx.fillText(rank, cx, baseline);
    cx += rankW + gapValue;
    ctx.fillStyle = COLOURS.text;
    ctx.fillText(value, cx, baseline);
    cx += valueW;
    ctx.font = `400 21px ${FONT}`;
    ctx.fillStyle = COLOURS.soft;
    ctx.fillText(unit, cx, baseline);
  }

  /** The rank's claw marks (an SVG drawn in currentColor) as a picture in the rank's colour. */
  function rankIconUrl(score) {
    if (!score?.icon) return "";
    const svg = score.icon.replace(/currentColor/g, score.colour)
      .replace(/width="([\d.]+)" height="([\d.]+)"/, (_, w, h) => `width="${w * 4}" height="${h * 4}"`)
      .replace(/^<svg(?![^>]*xmlns)/, '<svg xmlns="http://www.w3.org/2000/svg"');   // needed as a picture on its own
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  function draw(card, images) {
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext("2d");
    ctx.textBaseline = "alphabetic";

    // Background: black, with a faint crimson glow from the top right (the logo's colour).
    ctx.fillStyle = COLOURS.bg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    const glow = ctx.createRadialGradient(WIDTH - 80, 0, 0, WIDTH - 80, 0, 700);
    glow.addColorStop(0, "rgba(170, 0, 48, 0.32)");
    glow.addColorStop(1, "rgba(170, 0, 48, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // The player: avatar, name, Steam level, kicker.
    const avatarSize = 116;
    drawCover(ctx, images.avatar, PAD, PAD, avatarSize, avatarSize, 18);
    const textX = PAD + avatarSize + 32;
    const logoWidth = images.logo ? 200 : 0;
    const nameMax = WIDTH - textX - PAD - logoWidth - 40;

    ctx.font = `600 54px ${FONT}`;
    ctx.fillStyle = COLOURS.text;
    const name = fit(ctx, card.name || "Steam player", nameMax - (Number.isInteger(card.level) ? 120 : 0));
    ctx.fillText(name, textX, PAD + 58);
    if (Number.isInteger(card.level)) {
      const nameWidth = ctx.measureText(name).width;
      ctx.font = `600 22px ${FONT}`;
      const label = `Lv ${card.level}`;
      const pillW = ctx.measureText(label).width + 30;
      const pillX = textX + nameWidth + 18;
      roundRect(ctx, pillX, PAD + 22, pillW, 40, 20);
      ctx.lineWidth = 3;
      ctx.strokeStyle = card.levelColour || COLOURS.muted;
      ctx.stroke();
      ctx.fillStyle = COLOURS.text;
      ctx.fillText(label, pillX + 15, PAD + 50);
    }
    if (card.score) drawScorePill(ctx, card.score, images.rankIcon, textX, PAD + 76, nameMax);
    else {
      ctx.font = `400 26px ${FONT}`;
      ctx.fillStyle = COLOURS.soft;
      ctx.fillText(fit(ctx, card.kicker, nameMax), textX, PAD + 102);
    }

    if (images.logo) {
      const h = logoWidth * (images.logo.height / images.logo.width);
      ctx.drawImage(images.logo, WIDTH - PAD - logoWidth, PAD + 4, logoWidth, h);
    }

    // Four numbers in tiles, the tiles as tall as their text plus roomy padding. The numbers share
    // one size: the biggest (up to 64px) at which every one fits whole in its tile, never cut short.
    const stats = card.stats.slice(0, 4);
    const gap = 20;
    const padX = 30;    // padding inside a tile, left and right
    const padY = 34;    // and top and bottom
    const tileW = (WIDTH - PAD * 2 - gap * (stats.length - 1)) / stats.length;
    let valueSize = 64;
    const widest = () => {
      ctx.font = `600 ${valueSize}px ${FONT}`;
      return Math.max(...stats.map(([value]) => ctx.measureText(String(value)).width));
    };
    while (valueSize > 24 && widest() > tileW - padX * 2) valueSize -= 2;
    const labelSize = 22;
    const capHeight = valueSize * 0.74;   // how far the digits reach above their baseline
    const labelGap = 22;
    const tileH = padY + capHeight + labelGap + labelSize + padY;
    // Centred between the header and the footer (or above the highlight, when there is one).
    const tileY = card.highlight || card.playtime ? 236 : 210 + (350 - tileH) / 2;
    const valueY = tileY + padY + capHeight;
    stats.forEach(([value, label, colour], i) => {
      const x = PAD + i * (tileW + gap);
      roundRect(ctx, x, tileY, tileW, tileH, 16);
      ctx.fillStyle = COLOURS.panel;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLOURS.line;
      ctx.stroke();
      ctx.font = `600 ${valueSize}px ${FONT}`;
      const shown = String(value);
      ctx.fillStyle = paint(ctx, colour || COLOURS.text, x + padX, ctx.measureText(shown).width);
      ctx.fillText(shown, x + padX, valueY);
      ctx.font = `400 ${labelSize}px ${FONT}`;
      ctx.fillStyle = COLOURS.muted;
      ctx.fillText(fit(ctx, label, tileW - padX * 2), x + padX, valueY + labelGap + labelSize * 0.8);
    });

    // One highlight: e.g. the rarest unlock.
    const high = card.highlight;
    if (high) {
      const y = 410;
      const h = 124;
      roundRect(ctx, PAD, y, WIDTH - PAD * 2, h, 16);
      ctx.fillStyle = COLOURS.panel;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLOURS.line;
      ctx.stroke();
      const icon = 84;
      drawCover(ctx, images.highlight, PAD + 20, y + 20, icon, icon, 12);
      const tx = PAD + 20 + icon + 24;
      ctx.font = `600 42px ${FONT}`;
      const valueWidth = high.value ? ctx.measureText(high.value).width : 0;
      const textMax = WIDTH - PAD - 28 - valueWidth - 30 - tx;
      ctx.font = `600 17px ${FONT}`;
      ctx.fillStyle = COLOURS.muted;
      ctx.fillText(String(high.label).toUpperCase(), tx, y + 38);
      ctx.font = `500 30px ${FONT}`;
      ctx.fillStyle = COLOURS.text;
      ctx.fillText(fit(ctx, high.title, textMax), tx, y + 75);
      ctx.font = `400 21px ${FONT}`;
      ctx.fillStyle = COLOURS.soft;
      ctx.fillText(fit(ctx, high.subtitle, textMax), tx, y + 104);
      if (high.value) {
        ctx.font = `600 42px ${FONT}`;
        ctx.fillStyle = high.colour || COLOURS.text;
        ctx.textAlign = "right";
        ctx.fillText(high.value, WIDTH - PAD - 28, y + 78);
        ctx.textAlign = "left";
      }
    }

    // Or the playtime: all of it, how much went into perfect games, and that share as a bar.
    const time = !high && card.playtime;
    if (time) {
      const y = 410;
      const h = 124;
      roundRect(ctx, PAD, y, WIDTH - PAD * 2, h, 16);
      ctx.fillStyle = COLOURS.panel;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLOURS.line;
      ctx.stroke();
      const left = PAD + 30;
      const right = WIDTH - PAD - 30;
      const column = (x, label, value, colour, extra) => {
        ctx.font = `600 17px ${FONT}`;
        ctx.fillStyle = COLOURS.muted;
        ctx.fillText(label.toUpperCase(), x, y + 36);
        ctx.font = `600 40px ${FONT}`;
        const width = ctx.measureText(value).width;
        ctx.fillStyle = paint(ctx, colour, x, width);
        ctx.fillText(value, x, y + 80);
        if (extra) {
          ctx.font = `400 24px ${FONT}`;
          ctx.fillStyle = COLOURS.soft;
          ctx.fillText(extra, x + width + 14, y + 80);
        }
      };
      column(left, "Total playtime", time.total, COLOURS.text);
      column(left + 380, "In perfect games", time.perfect, PERFECT_FILL, time.share);
      // The bar: the perfect games' part of all the hours.
      const barY = y + h - 26;
      roundRect(ctx, left, barY, right - left, 8, 4);
      ctx.fillStyle = COLOURS.line;
      ctx.fill();
      const filled = (right - left) * Math.min(1, Math.max(0, time.fraction || 0));
      if (filled > 0) {
        roundRect(ctx, left, barY, Math.max(8, filled), 8, 4);
        ctx.fillStyle = paint(ctx, PERFECT_FILL, left, Math.max(8, filled));
        ctx.fill();
      }
    }

    // Where it's from.
    ctx.font = `400 22px ${FONT}`;
    ctx.fillStyle = COLOURS.muted;
    ctx.fillText(location.host || "cheevio.sylent.eu", PAD, HEIGHT - 40);
    return canvas;
  }

  const toBlob = (canvas) => new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image"))), "image/png");
    } catch (error) {
      reject(error);   // a picture that wasn't allowed tainted the canvas
    }
  });

  async function render(card) {
    try {
      await Promise.all([`600 54px ${FONT}`, `600 64px ${FONT}`, `400 22px ${FONT}`, `500 30px ${FONT}`]
        .map((font) => document.fonts?.load(font).catch(() => null)));
    } catch { /* no web font: the fallback fonts will do */ }
    const [avatar, highlight, logo, rankIcon] = await Promise.all([
      loadImage(card.avatar), loadImage(card.highlight?.image), loadImage("assets/cheevio-lockup.png"),
      loadImage(rankIconUrl(card.score)),
    ]);
    // With every picture; if one won't let the image be exported, with only Cheevio's own (logo,
    // rank icon); then with no pictures at all. Each failure goes to the console, to see what went wrong.
    const attempts = [{ avatar, highlight, logo, rankIcon }, { logo, rankIcon }, { logo }, {}];
    let failure;
    for (const images of attempts) {
      try {
        return await toBlob(draw(card, images));
      } catch (error) {
        failure = error;
        console.error("Cheevio: drawing the share image failed", error);
      }
    }
    throw failure;
  }

  /** The dialog: a preview, "Download", "Copy" (where the browser can) and "Close". */
  async function show(card) {
    const dialog = make("dialog", "share-dialog");
    dialog.setAttribute("aria-label", "Share image");
    const preview = make("div", "share-preview");
    preview.append(make("p", "loading", "Drawing your image…"));
    const actions = make("div", "share-actions");
    const close = make("button", "button", "Close");
    close.type = "button";
    actions.append(close);
    dialog.append(preview, actions);
    document.body.appendChild(dialog);

    let url = "";
    const finish = () => { dialog.remove(); if (url) URL.revokeObjectURL(url); };
    close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", finish);
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
    dialog.showModal();

    let blob;
    try {
      blob = await render(card);
    } catch {
      preview.replaceChildren(make("p", "loading", "Couldn't draw the image in this browser."));
      return;
    }
    url = URL.createObjectURL(blob);
    const image = make("img", "share-image");
    image.src = url;
    image.alt = "Your Cheevio share image";
    preview.replaceChildren(image);

    const download = make("a", "button button--primary", "Download");
    download.href = url;
    download.download = card.filename || "cheevio.png";
    actions.prepend(download);

    if (navigator.clipboard?.write && window.ClipboardItem) {
      const copy = make("button", "button", "Copy image");
      copy.type = "button";
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
          copy.textContent = "Copied ✓";
        } catch {
          copy.textContent = "Couldn't copy";
        }
        setTimeout(() => { copy.textContent = "Copy image"; }, 2000);
      });
      download.after(copy);
    }
    download.focus();
  }

  window.cheevio.share = { show };
})();
