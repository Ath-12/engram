// The frozen pass mark. README.md defines it. Do not change it.
export interface NeedResult {
  id: string;
  single: boolean;
  needs: boolean;
}

export function judge(results: NeedResult[]) {
  const count = (test: (result: NeedResult) => boolean) =>
    results.filter(test).length;
  const single = count(({ single }) => single);
  const needs = count(({ needs }) => needs);
  const gained = count((result) => result.needs && !result.single);
  const lost = count((result) => result.single && !result.needs);
  return {
    total: results.length,
    single,
    needs,
    gained,
    lost,
    recommended: needs - single >= 6 && lost <= 1,
  };
}
