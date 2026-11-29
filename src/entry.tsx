import React from 'react';
import { createRoot } from 'react-dom/client';
import { App, Shared } from './main';
class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="center-message">
        <p>页面加载遇到问题，已保存的项目不会丢失。</p>
        <button className="button secondary" onClick={() => location.reload()}>
          重新加载页面
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>{location.pathname.startsWith('/s/') ? <Shared /> : <App />}</AppErrorBoundary>,
);
