import {
  PDFDocument,
  concatTransformationMatrix,
  popGraphicsState,
  pushGraphicsState,
} from '../vendor/pdf-lib/pdf-lib-1.17.1.min.mjs';

const pageSizes = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
const orientationMatrices = [
  [1, 0, 0, 1, 0, 0],
  [-1, 0, 0, 1, 1, 0],
  [-1, 0, 0, -1, 1, 1],
  [1, 0, 0, -1, 0, 1],
  [0, -1, -1, 0, 1, 1],
  [0, -1, 1, 0, 0, 1],
  [0, 1, 1, 0, 0, 0],
  [0, 1, -1, 0, 1, 0],
];

function readExif(view, start, end) {
  if (end - start < 14 || view.getUint32(start) !== 0x45786966 ||
      view.getUint16(start + 4) !== 0) return 1;

  const tiff = start + 6;
  const order = view.getUint16(tiff);
  const littleEndian = order === 0x4949;
  if (!littleEndian && order !== 0x4d4d) return 1;
  if (view.getUint16(tiff + 2, littleEndian) !== 42) return 1;
  const directory = tiff + view.getUint32(tiff + 4, littleEndian);
  if (directory < tiff + 8 || directory + 2 > end) return 1;

  const entries = view.getUint16(directory, littleEndian);
  for (let index = 0, pos = directory + 2; index < entries && pos + 12 <= end; index++, pos += 12) {
    if (view.getUint16(pos, littleEndian) !== 0x0112 ||
        view.getUint16(pos + 2, littleEndian) !== 3 ||
        view.getUint32(pos + 4, littleEndian) !== 1) continue;
    const value = view.getUint16(pos + 8, littleEndian);
    return value >= 1 && value <= 8 ? value : 1;
  }
  return 1;
}

// Apply a phone photo's orientation in the PDF without re-encoding it.
function jpegOrientation(buffer) {
  const view = new DataView(buffer);
  let pos = 2;
  while (pos + 4 <= view.byteLength && view.getUint8(pos++) === 0xff) {
    while (pos < view.byteLength && view.getUint8(pos) === 0xff) pos++;
    if (pos + 3 > view.byteLength) break;
    const marker = view.getUint8(pos++);
    if (marker === 0xda || marker === 0xd9) break;
    const length = view.getUint16(pos);
    if (length < 2 || pos + length > view.byteLength) break;
    if (marker === 0xe1) {
      const orientation = readExif(view, pos + 2, pos + length);
      if (orientation !== 1) return orientation;
    }
    pos += length;
  }
  return 1;
}

function drawPage(pdf, image, mode, orientation) {
  const [imageWidth, imageHeight] = orientation >= 5
    ? [image.height, image.width] : [image.width, image.height];
  const [pageWidth, pageHeight] = mode === 'fit'
    ? [imageWidth * 0.75, imageHeight * 0.75] : pageSizes[mode] || pageSizes.a4;
  const page = pdf.addPage([pageWidth, pageHeight]);
  const scale = Math.min(pageWidth / imageWidth, pageHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  const x = (pageWidth - width) / 2;
  const y = (pageHeight - height) / 2;
  const [a, b, c, d, e, f] = orientationMatrices[orientation - 1];
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(a * width, b * height, c * width, d * height, x + e * width, y + f * height),
  );
  page.drawImage(image, { x: 0, y: 0, width: 1, height: 1 });
  page.pushOperators(popGraphicsState());
}

export async function imageToPdf(files, { mode = 'a4', onProgress = () => {} } = {}) {
  if (!files.length) throw new Error('اختر صورة واحدة على الأقل.');
  const pdf = await PDFDocument.create();
  pdf.setTitle('ملف الصور');
  pdf.setCreator('رِواق الجامعي');

  for (const [index, file] of files.entries()) {
    try {
      const data = await file.arrayBuffer();
      const bytes = new Uint8Array(data);
      const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      const png = pngSignature.every((value, offset) => bytes[offset] === value);
      if (!jpeg && !png) throw new Error('Unsupported image');
      const image = jpeg ? await pdf.embedJpg(bytes) : await pdf.embedPng(bytes);
      drawPage(pdf, image, mode, jpeg ? jpegOrientation(data) : 1);
    } catch (error) {
      throw new Error('تعذّر قراءة الصورة «' + (file.name || index + 1) + '». اختر ملف JPG أو PNG سليمًا.', { cause: error });
    }
    await onProgress(index + 1, files.length);
  }

  return new Blob([await pdf.save()], { type: 'application/pdf' });
}
