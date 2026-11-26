import { uiActions, useUIStore } from '../stores/uiStore';
import { ConfirmDialog } from './ConfirmDialog';
import { ContextMenu } from './ContextMenu';
import { Drawer } from './Drawer';
import { Toast } from './Toast';

/** 全局浮层宿主：Toast / 确认弹窗 / 右键菜单 / 抽屉，挂在 App 根部。 */
export function UIHost() {
  const toasts = useUIStore((state) => state.toasts);
  const confirmState = useUIStore((state) => state.confirm);
  const contextMenu = useUIStore((state) => state.contextMenu);
  const drawer = useUIStore((state) => state.drawer);

  return (
    <>
      {toasts.length > 0 && (
        <div className="qws-toasts">
          {toasts.map((toast) => (
            <Toast
              key={toast.id}
              message={toast.message}
              tone={toast.tone}
              durationMs={toast.durationMs}
              onClose={() => uiActions.dismissToast(toast.id)}
            />
          ))}
        </div>
      )}

      {confirmState && (
        <ConfirmDialog
          open
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          cancelLabel={confirmState.cancelLabel}
          danger={confirmState.danger}
          onConfirm={() => uiActions.resolveConfirm(true)}
          onCancel={() => uiActions.resolveConfirm(false)}
        />
      )}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={uiActions.closeContextMenu}
        />
      )}

      {drawer && (
        <Drawer
          open
          title={drawer.title}
          width={drawer.width}
          onOpenChange={(open) => {
            if (!open) uiActions.closeDrawer();
          }}
        >
          {drawer.content}
        </Drawer>
      )}
    </>
  );
}
