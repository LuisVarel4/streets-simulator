/** repeatable randomness for pictures drawn at build time */
export const seeded = (s: number) => () => { s = (s * 16807 + 11) % 2147483647; return s / 2147483647; };
