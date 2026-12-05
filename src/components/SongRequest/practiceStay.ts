export const PRACTICE_STAY_MINUTES = 1;
const PRACTICE_STAY_MS = PRACTICE_STAY_MINUTES * 60 * 1000;

export const watchPracticeStay = (page: Document, onPractice: () => void) => {
  let remaining = PRACTICE_STAY_MS;
  let visibleSince: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const onVisibilityChange = () => {
    if (visibleSince !== null) {
      remaining -= Math.max(0, Date.now() - visibleSince);
      visibleSince = null;
      clearTimeout(timer);
    }
    if (page.visibilityState !== 'visible') return;
    if (remaining <= 0) {
      page.removeEventListener('visibilitychange', onVisibilityChange);
      onPractice();
      return;
    }
    visibleSince = Date.now();
    timer = setTimeout(onVisibilityChange, remaining);
  };

  page.addEventListener('visibilitychange', onVisibilityChange);
  onVisibilityChange();
  return () => {
    clearTimeout(timer);
    page.removeEventListener('visibilitychange', onVisibilityChange);
  };
};
