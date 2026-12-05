import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { get } from '../../api/client.js';

export const fetchCategories = createAsyncThunk('catalog/fetchCategories', () => get('/categories'), {
  condition: (_arg, { getState }) => getState().catalog.categories.status !== 'loading',
});
export const fetchHomeSections = createAsyncThunk('catalog/fetchHomeSections', () => get('/products/sections/home'));

const remote = () => ({ items: [], status: 'idle', error: null });

const slice = createSlice({
  name: 'catalog',
  initialState: { categories: remote(), home: remote() },
  reducers: {},
  extraReducers: (b) => {
    for (const [thunk, key] of [
      [fetchCategories, 'categories'],
      [fetchHomeSections, 'home'],
    ]) {
      b.addCase(thunk.pending, (s) => {
        s[key].status = 'loading';
        s[key].error = null;
      })
        .addCase(thunk.fulfilled, (s, a) => {
          s[key].status = 'succeeded';
          s[key].items = a.payload;
        })
        .addCase(thunk.rejected, (s, a) => {
          s[key].status = 'failed';
          s[key].error = a.error.message;
        });
    }
  },
});

export default slice.reducer;
