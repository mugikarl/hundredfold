// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', 'drizzle/migrations/**', 'coverage/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        { considerDefaultExhaustiveForUnions: true },
      ],
    },
  },
  {
    files: ['web/src/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    // Tenant isolation: request-facing code reaches the database only through the
    // shop-scoped repositories (db/scoped.ts), never the raw client.
    files: [
      'server/src/routes/**/*.ts',
      'server/src/webhooks/**/*.ts',
      'server/src/middleware/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/db/client', '**/db/client.js'],
              message: 'Use forShop(shopId) from db/scoped instead of the raw db client.',
            },
          ],
        },
      ],
    },
  },
  {
    // Pure domain modules stay framework-free.
    files: ['server/src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'express',
                'drizzle-orm',
                'drizzle-orm/*',
                'mysql2',
                '@shopify/*',
                '**/db/*',
                '**/services/*',
              ],
              message: 'domain/ must stay pure.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.js', '*.config.ts', 'web/vite.config.ts'],
    ...tseslint.configs.disableTypeChecked,
  },
  prettier,
);
