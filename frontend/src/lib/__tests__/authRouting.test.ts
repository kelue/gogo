import { formatCountdown } from '../countdown';

declare const __dirname: string;
declare function require(name: string): unknown;

interface FsModule {
  readdirSync(
    dir: string,
    opts: { withFileTypes: true },
  ): Array<{ name: string; isDirectory(): boolean }>;
}

interface PathModule {
  posix: { join(...parts: string[]): string };
  join(...parts: string[]): string;
  resolve(...parts: string[]): string;
}

const fs = require('fs') as FsModule;
const path = require('path') as PathModule;

function listRouteFiles(dir: string, base = ''): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = path.posix.join(base, entry.name);
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listRouteFiles(full, rel));
    } else if (/\.(tsx?|jsx?)$/.test(entry.name)) {
      results.push(`./${rel}`);
    }
  }
  return results.sort();
}

describe('auth routing and countdown', () => {
  it('keeps (auth) and (app) as layout groups so (auth)/otp is never flattened as initial route', () => {
    const appDir = path.resolve(__dirname, '../../app');
    const files = listRouteFiles(appDir);

    expect(files).toContain('./(auth)/_layout.tsx');
    expect(files).toContain('./(app)/_layout.tsx');

    const { getRoutes } = require('expo-router/build/getRoutes') as {
      getRoutes: (
        ctx: { keys: () => string[]; (key: string): { default: () => null } },
        opts: { ignoreRequireErrors: boolean },
      ) => {
        children: Array<{
          route: string;
          type: string;
          children?: Array<{ route: string }>;
        }>;
      };
    };

    const ctx = Object.assign(() => ({ default: () => null }), {
      keys: () => files,
    });
    const tree = getRoutes(ctx, { ignoreRequireErrors: true });
    const rootRouteNames = tree.children.map((c) => c.route);

    // Neither (auth)/otp nor (auth)/login should be flattened directly under root.
    expect(rootRouteNames).not.toContain('(auth)/otp');
    expect(rootRouteNames).not.toContain('(auth)/login');

    const authGroup = tree.children.find((c) => c.route === '(auth)');
    expect(authGroup).toBeDefined();
    expect(authGroup?.type).toBe('layout');
    expect(authGroup?.children?.map((c) => c.route)).toEqual(
      expect.arrayContaining([
        'onboarding',
        'login',
        'email-login',
        'otp',
        'complete-profile',
        'profile-photo',
        'payment-setup',
      ]),
    );
  });

  it('formats OTP expiry countdown in M:SS format', () => {
    expect(formatCountdown(300)).toBe('5:00');
    expect(formatCountdown(65)).toBe('1:05');
    expect(formatCountdown(9)).toBe('0:09');
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(-12)).toBe('0:00');
  });
});
