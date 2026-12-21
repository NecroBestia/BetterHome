export function resolveVaultDir(
  argv?: readonly string[],
  env?: Record<string, string | undefined>,
): string;

export function deploy(options?: {
  argv?: readonly string[];
  env?: Record<string, string | undefined>;
  root?: string;
}): string;
