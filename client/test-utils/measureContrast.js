// Chromium resolves Tailwind's OKLCH colors. Composite translucent surfaces in
// paint order before measuring sRGB luminance, including inherited text colors.
export function measureContrast(main) {
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const paint = (color) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
  };
  const luminance = () => {
    const rgb = ctx.getImageData(0, 0, 1, 1).data.slice(0, 3);
    return rgb.reduce((sum, channel, i) => {
      const c = channel / 255;
      const linear = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      return sum + linear * [0.2126, 0.7152, 0.0722][i];
    }, 0);
  };
  const results = [];
  function check(element, color, label, minimum) {
    const layers = [];
    for (let node = element; node; node = node.parentElement) {
      layers.unshift(getComputedStyle(node).backgroundColor);
    }
    paint("white");
    layers.forEach(paint);
    const bg = luminance();
    paint(color);
    const fg = luminance();
    results.push({ label, minimum, ratio: (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) });
  }
  for (const el of main.querySelectorAll("*")) {
    if (!el.getClientRects().length || el.matches("option")) continue;
    const style = getComputedStyle(el);
    const text = Array.from(el.childNodes).filter(n => n.nodeType === Node.TEXT_NODE)
      .map(n => n.textContent).join("").trim();
    if (text || el.matches("select")) check(el, style.color, text || "Selected period", 4.5);
    if (el.matches("input") && el.value) check(el, style.color, "Input text", 4.5);
    if (el.matches("input,select")) check(el, style.borderColor, "Control border", 3);
    if (el.matches("input[placeholder]")) check(el, getComputedStyle(el, "::placeholder").color, "Placeholder", 4.5);
    if (el.matches(".h-full.rounded-full[style]") && el.clientWidth) {
      check(el.parentElement, style.backgroundColor, "Chart bar", 3);
    }
  }
  return results;
}
