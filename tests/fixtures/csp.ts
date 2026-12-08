import type { Page } from '@playwright/test';

export interface Violation {
  directive: string;
  blocked: string;
}

/**
 * Records the Content Security Policy violations a page reports. WebKit
 * reports style-src-attr whenever a <select> is created, even with no style
 * attribute, because its own control styling is inline; the select renders
 * the same either way, so that one report is left out. Check before taking a
 * screenshot: Playwright's WebKit screenshots add a <style> the policy blocks.
 */
export async function trackViolations(page: Page) {
  await page.addInitScript(() => {
    const store: { directive: string; blocked: string }[] = [];
    const state = window as unknown as {
      __csp: typeof store;
      __cspSelect: number;
    };
    state.__csp = store;
    state.__cspSelect = 0;
    document.addEventListener('securitypolicyviolation', (event) => {
      const target = event.target;
      if (
        event.violatedDirective === 'style-src-attr' &&
        target instanceof HTMLSelectElement &&
        !target.hasAttribute('style')
      ) {
        state.__cspSelect++;
        return;
      }
      store.push({
        directive: event.violatedDirective,
        blocked: event.blockedURI,
      });
    });
  });
  return () =>
    page.evaluate(() =>
      (window as unknown as { __csp: Violation[] }).__csp.slice(),
    );
}

/** How many of WebKit's <select> reports trackViolations left out. */
export function ignoredSelectReports(page: Page) {
  return page.evaluate(
    () => (window as unknown as { __cspSelect: number }).__cspSelect,
  );
}
