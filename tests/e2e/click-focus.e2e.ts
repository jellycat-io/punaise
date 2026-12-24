// Records whether the engine focuses a button on a mouse click: WebKit on macOS leaves it
// unfocused, as Safari does; the annotation says what CI's engines do. It asserts nothing.
import { test } from '@playwright/test';

test('a clicked button takes focus, or not', async ({ page, browserName }) => {
  await page.setContent('<button type="button">b</button>');
  await page.getByRole('button', { name: 'b' }).click();
  const focused = await page.evaluate(() => document.activeElement?.tagName === 'BUTTON');
  test
    .info()
    .annotations.push({ type: 'click-focus', description: `${browserName}: ${focused ? 'focused' : 'not focused'}` });
  console.log(`click-focus ${browserName} ${process.platform}: ${focused ? 'focused' : 'not focused'}`);
});
