import { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Diamond, Search, Settings } from 'lucide-react';

import { APP_NAME } from '../../shared/constants';
import { CharacterSwitcher } from '../features/home/CharacterSwitcher';
import { SearchOverlay } from '../features/search/SearchOverlay';

function navClass({ isActive }: { isActive: boolean }): string {
  return `qws-topbar__nav-link${isActive ? ' is-active' : ''}`;
}

/** 顶栏 44px（R12）：应用名、首页/词条库导航、角色切换插槽、搜索与设置入口。 */
export function TopBar() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  const onSettings = location.pathname === '/settings';

  return (
    <>
      <header className="qws-topbar">
        <button type="button" className="qws-topbar__brand" onClick={() => navigate('/')}>
          <Diamond size={16} aria-hidden="true" />
          {APP_NAME}
        </button>
        <nav className="qws-topbar__nav" aria-label="主导航">
          <NavLink to="/" end className={navClass}>
            首页
          </NavLink>
          <NavLink to="/terms" className={navClass}>
            词条库
          </NavLink>
        </nav>
        <div className="qws-topbar__spacer" />
        <div className="qws-topbar__slot">
          <CharacterSwitcher />
        </div>
        <button
          type="button"
          className="qws-topbar__search"
          onClick={() => setSearchOpen(true)}
        >
          <Search size={14} aria-hidden="true" />
          搜索
        </button>
        <button
          type="button"
          className="qws-topbar__search"
          aria-label="设置"
          title="设置"
          aria-current={onSettings ? 'page' : undefined}
          style={
            onSettings
              ? {
                  borderColor: 'var(--qws-color-accent)',
                  color: 'var(--qws-color-accent-strong)',
                }
              : undefined
          }
          onClick={() => navigate('/settings')}
        >
          <Settings size={14} aria-hidden="true" />
        </button>
      </header>
      <SearchOverlay open={searchOpen} onOpenChange={setSearchOpen} />
    </>
  );
}
