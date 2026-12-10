const containerSelector = ':is(#image-occlusion-container, #user-content-image-occlusion-container)';
const toggleSelector = ':is(#toggle, #user-content-toggle)';
const maskSelector = '[data-apkg-mask][data-apkg-shape]';
const MAX_SIDE = 2400;

function shapeData(source) {
  const separator = source.indexOf(':');
  const type = source.slice(0, separator);
  const props = Object.create(null);
  for (const match of source.slice(separator).matchAll(/:([a-z]+)=((?:\\[:\\]|[^:\\])*)/g)) {
    props[match[1]] = match[2].replace(/\\([:\\])/g, '$1');
  }
  return {type, props};
}

function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function paintMask(context, mask, width, height) {
  const {type, props, mode} = mask;
  const x = number(props.left) * width;
  const y = number(props.top) * height;
  const angle = number(props.angle) * Math.PI / 5000;
  const highlight = mode === 'highlight';
  context.save();
  try {
    context.translate(x, y);
    if (type !== 'polygon') context.rotate(angle);
    context.fillStyle = '#ff8e8e';
    if (mode === 'inactive') {
      context.fillStyle = '#ffeba2';
      if (props.fill && props.fill !== '#ffeba2') context.fillStyle = props.fill;
    }
    context.strokeStyle = highlight ? '#ff8e8e' : '#212121';
    context.beginPath();
    if (type === 'rect') {
      const w = number(props.width) * width;
      const h = number(props.height) * height;
      if (w <= 0 || h <= 0) return false;
      context.rect(0, 0, w, h);
    } else if (type === 'ellipse') {
      const rx = number(props.rx) * width;
      const ry = number(props.ry) * height;
      if (rx <= 0 || ry <= 0) return false;
      context.ellipse(rx, ry, rx, ry, 0, 0, Math.PI * 2);
    } else if (type === 'polygon') {
      const points = props.points?.trim().split(/\s+/).map(pair => pair.split(',').map(Number)) ?? [];
      if (points.length < 3 || points.some(pair => pair.length !== 2 || pair.some(n => !Number.isFinite(n)))) return false;
      const minX = points.reduce((min, [px]) => Math.min(min, px), Infinity);
      const minY = points.reduce((min, [, py]) => Math.min(min, py), Infinity);
      for (const [px, py] of points) context.lineTo((px - minX) * width, (py - minY) * height);
      context.closePath();
    } else if (type === 'text' && mode === 'fixed') {
      const text = props.text?.split('\n') ?? [''];
      const size = Math.max(1, number(props.fs, 40 / height) * height * number(props.scale, 1));
      context.font = `${size}px sans-serif`;
      context.textBaseline = 'top';
      const lineHeight = size * 1.2;
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, Math.max(...text.map(line => context.measureText(line).width)) + 4, text.length * lineHeight + 4);
      context.fillStyle = '#000000';
      if (props.fill) context.fillStyle = props.fill;
      text.forEach((line, index) => context.fillText(line, 2, index * lineHeight + 2));
      return true;
    } else {
      return false;
    }
    if (!highlight) context.fill();
    context.stroke();
    return true;
  } finally {
    context.restore();
  }
}

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => finish(reject), 5000);
    function finish(callback) {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      callback(image);
    }
    image.onload = () => finish(resolve);
    image.onerror = () => finish(reject);
    image.src = source;
  });
}

async function composeImage(image, masks, urls) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  for (const mask of masks) {
    if (!paintMask(context, mask, canvas.width, canvas.height)) throw new Error('Invalid image mask');
  }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Image composition failed');
  const generated = URL.createObjectURL(blob);
  urls.push(generated);
  return generated;
}

export function occlusionContainer(face) {
  return face.querySelector(containerSelector);
}

export async function prepareOcclusion(face, container, answerSide, objectUrls) {
  const markers = [...face.querySelectorAll(maskSelector)];
  const shapes = markers.map(element => ({
    ...shapeData(element.dataset.apkgShape), mode: element.dataset.apkgMask,
  }));
  const visible = shapes.filter(shape => shape.mode !== 'inactive' || shape.props.oi === '1');
  markers.forEach(element => element.remove());
  container.querySelectorAll('canvas').forEach(element => element.remove());
  face.querySelector(toggleSelector)?.remove();
  const element = container.querySelector('img');
  const source = element?.getAttribute('src');
  const hasTarget = shapes.some(shape => shape.mode === (answerSide ? 'highlight' : 'active'));
  try {
    if (!source?.startsWith('blob:') || !hasTarget) throw new Error('Image or mask missing');
    const image = await loadImage(source);
    const masked = await composeImage(image, visible, objectUrls);
    element.removeAttribute('srcset');
    element.src = masked;
    if (answerSide && shapes.some(shape => shape.props.oi === '1')) {
      const text = visible.filter(shape => shape.type === 'text');
      element.dataset.apkgMaskedImage = masked;
      element.dataset.apkgUnmaskedImage = text.length ? await composeImage(image, text, objectUrls) : source;
    }
  } catch (error) {
    console.warn('画像穴埋めの描画に失敗:', error);
    container.textContent = '画像穴埋めを表示できませんでした。';
  }
}
