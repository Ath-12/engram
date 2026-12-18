import { expect, test } from 'vitest';
import { fitSphere, freeFrame } from './galaxy-framing';

const full = (width: number, height: number) => ({
  left: 0,
  top: 0,
  right: width,
  bottom: height,
});

test('fits a sphere with a 12% margin using the limiting field of view', () => {
  const fov = 46;
  const vertical = (Math.PI * fov) / 360;
  const wide = fitSphere(2, 0.05, fov, 1920, 1080, full(1920, 1080), 0.01);
  const narrow = fitSphere(2, 0.05, fov, 390, 844, full(390, 844), 0.01);
  expect(wide.distance).toBeCloseTo((2 * 1.12) / Math.sin(vertical));
  expect(narrow.distance).toBeCloseTo(
    (2 * 1.12) / Math.sin(Math.atan((Math.tan(vertical) * 390) / 844)),
  );
  expect(narrow.distance).toBeGreaterThan(wide.distance);
});

test('fits and centers the constellation in the unobstructed part of the viewport', () => {
  const bounds = { left: 400, top: 200, right: 1600, bottom: 800 };
  const fit = fitSphere(1, 0.05, 46, 1600, 1000, bounds, 0.01);
  expect(fit.offsetX).toBe(-200);
  expect(fit.offsetY).toBe(0);
  const vertical = Math.atan((Math.tan((Math.PI * 46) / 360) * 600) / 1000);
  expect(fit.distance).toBeCloseTo(1.12 / Math.sin(vertical));
});

test('small and coincident note groups get a local finite frame that respects the near plane', () => {
  const small = fitSphere(0.015, 0.01, 46, 1920, 1080, full(1920, 1080), 0.001);
  const single = fitSphere(0, 0.01, 46, 1920, 1080, full(1920, 1080), 0.001);
  expect(small.distance).toBeLessThan(0.05);
  expect(single.distance).toBeGreaterThan(0.01);
  expect(single.distance).toBeLessThan(small.distance);
  const clipped = fitSphere(0, 0.01, 46, 1920, 1080, full(1920, 1080), 0.1);
  expect(clipped.distance).toBeGreaterThanOrEqual(0.2);
});

test('finds free canvas space above a mobile inspector and left of a desktop inspector', () => {
  expect(
    freeFrame(390, 844, [
      { left: 0, top: 0, right: 390, bottom: 210 },
      { left: 0, top: 560, right: 390, bottom: 844 },
    ]),
  ).toEqual({ left: 24, top: 222, right: 366, bottom: 548 });
  expect(
    freeFrame(1920, 1080, [{ left: 1400, top: 0, right: 1920, bottom: 1080 }]),
  ).toEqual({ left: 24, top: 24, right: 1388, bottom: 1056 });
});
