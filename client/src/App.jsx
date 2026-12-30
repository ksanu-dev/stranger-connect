import { useEffect, useState } from 'react';
import { Landing } from './pages/Public.jsx';

export default function App() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.theme ||
        (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.theme = theme;
    } catch {
      // Storage unavailable
    }
  }, [theme]);

  const themeBtn = (
    <button
      className="btn icon"
      aria-label="Toggle dark mode"
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
    >
      {theme === 'dark' ? '☀️' : '🌙'}
    </button>
  );

  return (
    <>
      <header className="nav">
        <a className="brand" href="#/">
          💬 <span>Stranger Connect</span>
        </a>

        <div className="row">
          {themeBtn}
        </div>
      </header>

      <main>
        <Landing />
      </main>
    </>
  );
}

