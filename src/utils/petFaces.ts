// Парсер лиц FACE_* из прошивки ArduinoPet.ino: единый источник масок 8×8.
// Каждая строка маски — байт 0bXXXXXXXX, где 1 = зажжённый светодиод.
export type FaceMask = number[];
export type FaceMap = Record<string, FaceMask>;

/** Извлекает все FACE_*[8] = { ... } маски из исходного кода прошивки. */
export function parseFaces(source: string): FaceMap {
  const faces: FaceMap = {};
  for (const match of source.matchAll(/(FACE_\w+)\[8\]\s*=\s*\{([^}]+)\}/g)) {
    const bytes = match[2]
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((literal) => parseInt(literal.replace(/^0b/, ''), 2));
    if (bytes.length === 8) faces[match[1]] = bytes;
  }
  return faces;
}

/** Маска лица в массив строк "0b..." для генерации C++ кода. */
export function faceToCppLiteral(mask: FaceMask): string {
  return mask.map((byte) => `0b${byte.toString(2).padStart(8, '0')}`).join(', ');
}

/** Считает зажжённые диоды на строке маски (байт → количество единичных битов). */
export function rowLitCount(byteValue: number): number {
  return byteValue.toString(2).split('1').length - 1;
}

/** Общее число зажжённых диодов в маске. */
export function totalLitCount(mask: FaceMask): number {
  return mask.reduce((sum, byte) => sum + rowLitCount(byte), 0);
}
