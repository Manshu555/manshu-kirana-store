import { BrowserRouter } from 'react-router';
import { Provider } from 'react-redux';
import { store } from './app/store.js';
import { VisualModeProvider } from './context/VisualModeContext.jsx';
import AppRoutes from './routes/AppRoutes.jsx';

export default function App() {
  return (
    <Provider store={store}>
      <VisualModeProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </VisualModeProvider>
    </Provider>
  );
}
