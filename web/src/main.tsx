import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { router } from './routes';
import { applySourceFromUrl } from './state/device';
import './styles.css';
import './ui/motion.css';
import './ui/health.css';

void applySourceFromUrl();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
