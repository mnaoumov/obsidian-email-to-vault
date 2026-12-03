import type { Linter } from 'eslint';

import { defineEslintConfigs } from '@mnaoumov/obsidian-dev-toolkit/linters/eslint-config';
import { defineConfig } from 'eslint/config';

export const configs: Linter.Config[] = defineEslintConfigs({
  customConfigs(context) {
    return defineConfig([
      {
        rules: {
          'obsidianmd/ui/sentence-case': [
            'error',
            {
              acronyms: ['HTML', 'ID', 'IMAP', 'TLS', 'SSL'],
              // The quoted words are labels in the Google Cloud console, spelled as they are there.
              brands: ['Audience', 'Clients', 'Desktop app', 'Google', 'Google Cloud', 'Mail.tm', 'Microsoft', 'Microsoft Entra']
            }
          ]
        }
      },
      {
        // The OAuth 2.0 parameter names are snake_case, fixed by the RFCs.
        files: ['src/providers/imap/oauth/*.ts'],
        rules: {
          camelcase: 'off'
        }
      },
      {
        // Desktop only: loaded through a dynamic import that a `Platform.isDesktop` check guards. Node's `http` is the only
        // way to receive the loopback redirect, and esbuild keeps a dynamic `import('node:http')` the renderer cannot resolve.
        files: ['src/providers/imap/oauth/oauth-loopback-listener.ts'],
        rules: {
          'import-x/no-nodejs-modules': 'off',
          'obsidianmd/no-nodejs-modules': 'off'
        }
      },
      {
        /*
         * No-app integration tests run in a plain Node.js environment (no Obsidian, no `window`), so
         * native globals such as `fetch` are reached through `globalThis`. They also drive the real
         * mail.tm API rather than Obsidian, so Obsidian's `requestUrl` is not the right call there and
         * the ban on the native `fetch` does not apply.
         */
        files: ['**/*.no-app.integration.test.ts'],
        rules: {
          'no-restricted-globals': 'off',
          'obsidianmd/no-global-this': 'off'
        }
      },
      {
        // Scoped like the toolkit's own in-house block, the only one that loads the `typescript-dev-toolkit` plugin.
        files: context.allFiles(),
        rules: {
          'typescript-dev-toolkit/no-undefined-return-type': 'error'
        }
      }
    ]);
  }
});
