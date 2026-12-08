import { describe, expect, it } from 'vitest';
import { canvasBlob } from './image';

const png = [137, 80, 78, 71, 13, 10, 26, 10];
const dataUrl = (type: string, bytes: number[]) =>
  `data:${type};base64,${btoa(String.fromCharCode(...bytes))}`;

describe('canvasBlob', () => {
  it('turns the encoded canvas into a blob of the same bytes and type', async () => {
    const bytes = [...png, 0, 255, 128];
    const blob = await canvasBlob(
      { toDataURL: () => dataUrl('image/png', bytes) },
      'image/png',
    );
    expect(blob.type).toBe('image/png');
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual(bytes);
  });

  it('asks the canvas for the requested type and JPEG quality', async () => {
    const calls: unknown[][] = [];
    await canvasBlob(
      {
        toDataURL: (...args: unknown[]) => {
          calls.push(args);
          return dataUrl('image/jpeg', [0xff, 0xd8, 0xff]);
        },
      },
      'image/jpeg',
    );
    expect(calls).toEqual([['image/jpeg', 0.95]]);
  });

  it('rejects when the browser encodes a different type or nothing', async () => {
    await expect(
      canvasBlob({ toDataURL: () => dataUrl('image/png', png) }, 'image/jpeg'),
    ).rejects.toThrow('Image encoding failed');
    await expect(
      canvasBlob({ toDataURL: () => 'data:,' }, 'image/png'),
    ).rejects.toThrow('Image encoding failed');
  });

  it('rejects instead of throwing when the canvas cannot be read', async () => {
    const result = canvasBlob(
      {
        toDataURL: () => {
          throw new DOMException('Tainted canvas', 'SecurityError');
        },
      },
      'image/png',
    );
    await expect(result).rejects.toThrow('Tainted canvas');
  });
});
