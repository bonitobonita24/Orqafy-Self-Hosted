// @orqafy/storage ESLint (flat config) — ports packages/storage/.eslintrc.cjs.
import { baseConfig } from '../../eslint.base.mjs';

// ORQ-72: adapters + contract test define/exercise listObjects, so the LIST ban is lifted here.
export default baseConfig({ tsconfigRootDir: import.meta.dirname, allowBucketList: true });
