import { configureStore } from '@reduxjs/toolkit';
import { setupListeners } from '@reduxjs/toolkit/query';
import { api, sessions } from './api';

export const store = configureStore({
  devTools: import.meta.env.DEV,
  reducer: {
    [api.reducerPath]: api.reducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(api.middleware),
});

setupListeners(store.dispatch);
window.addEventListener('storage', () => {
  if (sessions.sync()) store.dispatch(api.util.resetApiState());
});
