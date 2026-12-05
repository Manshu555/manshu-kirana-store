import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { get, patch, post } from '../../api/client.js';
import { setLanguage } from '../../i18n/index.js';
import { applyTextSize } from '../../components/prefs/TextSizeToggle.jsx';

function syncPreferencesToDevice(prefs) {
  if (!prefs) return;
  if (prefs.language === 'en' || prefs.language === 'hi') {
    setLanguage(prefs.language, { persist: true });
  }
  if (typeof prefs.largeText === 'boolean') {
    const size = prefs.largeText ? 'large' : 'normal';
    try {
      const current = localStorage.getItem('mks_text_size');
      if (current !== 'larger' || !prefs.largeText) {
        localStorage.setItem('mks_text_size', size);
        applyTextSize(size);
      }
    } catch {
      /* ignore */
    }
  }
  if (typeof prefs.visualMode === 'boolean') {
    try {
      localStorage.setItem('mks_visual_mode', String(prefs.visualMode));
      window.dispatchEvent(new CustomEvent('mks:visual-mode', { detail: prefs.visualMode }));
    } catch {
      /* ignore */
    }
  }
}

export const fetchMe = createAsyncThunk('auth/me', async (_, { rejectWithValue }) => {
  try {
    const data = await get('/auth/session');
    if (data.user) syncPreferencesToDevice(data.user.preferences);
    return data.user || null;
  } catch (e) {
    return rejectWithValue({ status: e.status, code: e.code, message: e.message });
  }
});

export const loginUser = createAsyncThunk('auth/login', async (credentials, { rejectWithValue }) => {
  try {
    const data = await post('/auth/login', credentials);
    syncPreferencesToDevice(data.user?.preferences);
    return data.user;
  } catch (e) {
    return rejectWithValue({ status: e.status, code: e.code, params: e.params, message: e.message });
  }
});

export const registerUser = createAsyncThunk('auth/register', async (payload, { rejectWithValue }) => {
  try {
    const data = await post('/auth/register', payload);
    syncPreferencesToDevice(data.user?.preferences);
    return data.user;
  } catch (e) {
    return rejectWithValue({ status: e.status, code: e.code, params: e.params, message: e.message });
  }
});

export const logoutUser = createAsyncThunk('auth/logout', async (opts = {}) => {
  await post('/auth/logout', opts).catch(() => {});
  return null;
});

export const savePreferences = createAsyncThunk('auth/savePreferences', async (prefs, { rejectWithValue }) => {
  try {
    const data = await patch('/users/me/preferences', prefs);
    return data.user;
  } catch (e) {
    return rejectWithValue({ status: e.status, code: e.code, message: e.message });
  }
});

const slice = createSlice({
  name: 'auth',
  initialState: { user: null, status: 'idle', checked: false },
  reducers: {
    clearAuth(state) {
      state.user = null;
      state.status = 'idle';
      state.checked = true;
    },
  },
  extraReducers: (b) => {
    b.addCase(fetchMe.pending, (s) => {
      if (!s.checked) s.status = 'loading';
    })
      .addCase(fetchMe.fulfilled, (s, { payload }) => {
        s.user = payload;
        s.status = payload ? 'succeeded' : 'idle';
        s.checked = true;
      })
      .addCase(fetchMe.rejected, (s) => {
        s.user = null;
        s.status = 'idle';
        s.checked = true;
      })
      .addCase(loginUser.fulfilled, (s, { payload }) => {
        s.user = payload;
        s.status = 'succeeded';
        s.checked = true;
      })
      .addCase(registerUser.fulfilled, (s, { payload }) => {
        s.user = payload;
        s.status = 'succeeded';
        s.checked = true;
      })
      .addCase(logoutUser.fulfilled, (s) => {
        s.user = null;
        s.status = 'idle';
        s.checked = true;
      })
      .addCase(savePreferences.fulfilled, (s, { payload }) => {
        s.user = payload;
      });
  },
});

export const { clearAuth } = slice.actions;
export default slice.reducer;
