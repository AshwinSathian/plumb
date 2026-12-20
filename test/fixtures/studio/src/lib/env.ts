// Required settings fail at the first import, not on the first request that needs them.
export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
