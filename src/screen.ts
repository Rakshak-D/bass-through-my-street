/** The window's size. Asking the page for it inside a frame can force a whole layout, so it is kept here. */
export const screen = { w: innerWidth, h: innerHeight };
addEventListener('resize', () => { screen.w = innerWidth; screen.h = innerHeight; });
