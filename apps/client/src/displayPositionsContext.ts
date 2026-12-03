import { createContext } from 'react';
import type { TokenMoves } from './useTokenMoves';

// Where each token is shown (it lags the server while walking) and which tokens
// are still on their way. See useTokenMoves.
const displayPositionsContext = createContext<TokenMoves>({ positions: {}, anchors: {}, moving: [] });
export default displayPositionsContext;
