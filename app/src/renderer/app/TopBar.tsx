import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { Diamond, Search } from 'lucide-react';

import { APP_NAME } from '../../shared/constants';
import { CharacterSwitcher } from '../features/home/CharacterSwitcher';
import { SearchOverlay } from '../features/search/SearchOverlay';

function navClass({ isActive }: { isActive: boolean }): string {
  return `qws-topbar__nav-link${isActive ? ' is-active' : ''}`;
}

/** 顶栏 44px（R12）：应用名、首页/词条库导航、角色切换插槽、搜索插槽。 */
export function TopBar() {
  const navigate = useNavigate();
  const [searchOpen, setSearchOpen] = useState(false);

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
      </header>
      <SearchOverlay open={searchOpen} onOpenChange={setSearchOpen} />
    </>
  );
}
