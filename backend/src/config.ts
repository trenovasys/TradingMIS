export function required(name: string, minLength = 1): string {
  const value = process.env[name] ?? '';
  if (value.length < minLength) throw new Error(`${name} must be set (at least ${minLength} characters)`);
  return value;
}
