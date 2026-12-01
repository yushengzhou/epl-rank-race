import { expect, test } from "@playwright/test";

const isPhone = (testInfo) => testInfo.project.name.startsWith("phone");

test.beforeEach(async ({ page }) => {
  await page.goto("./");
  await expect(page.locator("body[data-ready=true]")).toBeAttached();
});

test("landing: all 20 lines grey, prompt, credit, no horizontal page scroll", async ({ page }) => {
  await expect(page.locator(".greys .club-line")).toHaveCount(20);
  await expect(page.locator(".sel")).toHaveCount(0);
  await expect(page.locator("#prompt")).toBeVisible();
  await expect(page.locator("#prompt")).toContainText("Click a club");
  await expect(page.locator("footer")).toContainText("football-data.co.uk");
  await expect(page.locator("footer")).toContainText("market expectation");
  await expect(page.locator(".club-pill")).toHaveCount(20);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("hover pre-lights a line (desktop)", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "no hover on touch");
  await page.locator('.club-pill[data-code="NFO"]').hover();
  await expect(page.locator('.greys .club-line[data-code="NFO"]')).toHaveClass(/hot/);
});

test("select a club: coloured line, expected line, card, fate strip", async ({ page }) => {
  await page.locator('.club-pill[data-code="NFO"]').click();
  await expect(page.locator('.sel[data-code="NFO"]')).toHaveCount(1);
  await expect(page.locator("#prompt")).toBeHidden();
  await expect(page.locator("#card")).toContainText("Nottingham Forest");
  await expect(page.locator("#card")).toContainText("Final position");
  await expect(page.locator("#card .form span")).toHaveCount(38);
  await expect(page.locator(".fate-title").first()).toContainText("CHAMPIONS LEAGUE");
  await expect(page).toHaveURL(/clubs=NFO/);
});

test("clicking or tapping a line selects its club", async ({ page }, testInfo) => {
  const path = page.locator('.greys .club-line[data-code="NFO"]');
  await path.scrollIntoViewIfNeeded();
  // a point on the line, half-way through the season, in page coordinates
  const pt = await path.evaluate((el) => {
    const p = el.getPointAtLength(el.getTotalLength() / 2);
    const m = el.getScreenCTM();
    return { x: p.x * m.a + m.e, y: p.y * m.d + m.f };
  });
  if (isPhone(testInfo)) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
  // lines cross, so the club on top at that pixel is selected; one club must be
  await expect(page.locator(".sel")).toHaveCount(1);
  await expect(page.locator("#prompt")).toBeHidden();
});

test("view toggles and season picker", async ({ page }) => {
  await page.locator('.club-pill[data-code="LIV"]').click();
  await page.getByRole("button", { name: "Points", exact: true }).click();
  await expect(page.getByRole("button", { name: "Points", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".axis-title").first()).toHaveText("POINTS");
  await page.getByRole("button", { name: "Half-time table" }).click();
  await expect(page.locator(".axis-title").first()).toHaveText("HALF-TIME TABLE POSITION");
  await page.getByRole("button", { name: "Position" }).click();
  await page.locator("#season").selectOption("2019-20");
  await expect(page.locator(".kicker select")).toHaveValue("2019-20");
  await expect(page.locator("#card")).toContainText("2019-20 season");
  await expect(page.locator("#card")).toContainText("Liverpool");
});

test("compare up to three clubs", async ({ page }) => {
  await page.locator("#compare").click();
  for (const code of ["LIV", "ARS", "MCI", "NFO"]) {
    await page.locator(`.club-pill[data-code="${code}"]`).click();
  }
  await expect(page.locator(".sel")).toHaveCount(3);
  await expect(page.locator('.sel[data-code="LIV"]')).toHaveCount(0);
  await expect(page.locator("#card .focus-tabs .club-pill")).toHaveCount(3);
  await page.locator('#card .focus-tabs [data-focus="ARS"]').click();
  await expect(page.locator("#card .club-name")).toHaveText(/Arsenal/i);
  await page.locator("#clear").click();
  await expect(page.locator(".sel")).toHaveCount(0);
});

test("keyboard: select with Enter, step through matches with arrows", async ({ page }) => {
  await page.locator('.club-pill[data-code="NFO"]').focus();
  await page.keyboard.press("Enter");
  await expect(page.locator('.sel[data-code="NFO"]')).toHaveCount(1);
  await page.locator("#chart").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#tip")).toBeVisible();
  await expect(page.locator("#tip")).toContainText("Match 1");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#tip")).toContainText("Match 2");
  await page.keyboard.press("Escape");
  await expect(page.locator("#tip")).toBeHidden();
});

test("point details on hover or tap", async ({ page }, testInfo) => {
  await page.locator('.club-pill[data-code="NFO"]').click();
  const dot = page.locator('.sel[data-code="NFO"] circle.dot-hit').nth(9);
  await dot.scrollIntoViewIfNeeded();
  if (isPhone(testInfo)) await dot.tap();
  else await dot.hover();
  await expect(page.locator("#tip")).toBeVisible();
  await expect(page.locator("#tip")).toContainText("Match 10");
  await expect(page.locator("#tip")).toContainText("pts");
});

test("phone layout: card below chart, chart scrolls sideways", async ({ page }, testInfo) => {
  test.skip(!isPhone(testInfo), "phone only");
  await page.locator('.club-pill[data-code="NFO"]').tap();
  const chart = await page.locator("#chart-scroll").boundingBox();
  const card = await page.locator("#card").boundingBox();
  expect(card.y).toBeGreaterThan(chart.y + chart.height - 1);
  const scrollable = await page
    .locator("#chart-scroll")
    .evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(scrollable).toBe(true);
});

test("loads quickly", async ({ page }) => {
  const ms = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    return nav.loadEventEnd - nav.startTime;
  });
  expect(ms).toBeLessThan(2000);
});

test("points deductions are explained on the card", async ({ page }) => {
  await page.goto("./#season=2023-24&clubs=EVE");
  await expect(page.locator("#card")).toContainText("Everton");
  await expect(page.locator("#card")).toContainText("deduction of 8");
});

test("curated turning points show as markers and in the card", async ({ page }) => {
  // inject a test entry; the real data/turning_points.yaml starts empty
  await page.route("**/data/2024-25.json", async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    json.turning_points = [
      { season: "2024-25", club: "NFO", round: 10, note: "Test marker", source: "https://example.org/" },
    ];
    await route.fulfill({ response: res, json });
  });
  await page.goto("./?tp=1#season=2024-25&clubs=NFO");
  await expect(page.locator('.sel[data-code="NFO"] circle.tp')).toHaveCount(1);
  await expect(page.locator("#card")).toContainText("Test marker");
});
