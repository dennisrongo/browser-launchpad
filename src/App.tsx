import { useEffect, useMemo, useState } from 'react'
import { Plus } from 'lucide-react'

import type { WidgetConfig } from './types'
import { ConfirmDialog, isDialogOpen } from './components/Dialog'
import { Greeting } from './components/Greeting'
import { Header } from './components/Header'
import { MoveWidgetDialog } from './components/MoveWidgetDialog'
import { PageTabs } from './components/PageTabs'
import { SettingsModal } from './components/SettingsModal'
import { WidgetCard } from './components/WidgetCard'
import { WidgetConfigModal } from './components/WidgetConfigModal'
import { WidgetTypeSelector } from './components/WidgetTypeSelector'
import { useDashboard } from './hooks/useDashboard'
import { useWidgetDrag } from './hooks/useWidgetDrag'
import { isEditableTarget } from './utils/isEditableTarget'
import { findWidget, getColumns } from './utils/widgetLayout'

const DESIGN_WIDTH = 1440
const MIN_COLUMN_WIDTH = 360

type OpenDialog =
  | { type: 'add-widget' }
  | { type: 'settings' }
  | { type: 'delete-page'; pageId: string }
  | { type: 'delete-widget'; widgetId: string }
  | { type: 'move-widget'; widgetId: string }
  | { type: 'configure-widget'; widgetId: string }

function LoadingState() {
  return (
    <div aria-busy="true" aria-label="Loading your dashboard">
      <div className="topbar" />
      <main className="workspace">
        <div className="skeleton mb-[18px] h-8 w-56" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="widget h-48">
              <div className="skeleton h-4 w-24" />
              <div className="skeleton mt-4 flex-1" />
            </div>
          ))}
        </div>
      </main>
    </div>
  )
}

function App() {
  const { pages, settings, isReady, activePage, activeIndex, setActivePageId, setSettings, actions } = useDashboard()
  const [isEditMode, setIsEditMode] = useState(false)
  const [dialog, setDialog] = useState<OpenDialog | null>(null)

  const columnCount = settings.grid_columns
  const gap = settings.grid_gap
  const widgets = useMemo(() => activePage?.widgets ?? [], [activePage])
  const columns = useMemo(() => getColumns(widgets, columnCount), [widgets, columnCount])
  const { draggedId, dropTarget, startDrag, endDrag } = useWidgetDrag({
    widgets,
    columnCount,
    onDrop: actions.placeWidget,
  })

  const cardActions = useMemo(
    () => ({
      onEdit: (widgetId: string) => setDialog({ type: 'configure-widget', widgetId }),
      onMove: (widgetId: string) => setDialog({ type: 'move-widget', widgetId }),
      onDelete: (widgetId: string) => setDialog({ type: 'delete-widget', widgetId }),
      onRename: (widgetId: string, title: string) => void actions.renameWidget(widgetId, title),
      onClone: (widgetId: string) => void actions.cloneWidget(widgetId),
      onConfigChange: (widgetId: string, config: WidgetConfig) => void actions.changeWidgetConfig(widgetId, config),
      onBookmarkTransfer: actions.transferBookmark,
    }),
    [actions]
  )

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (isEditableTarget(event.target) || isDialogOpen() || pages.length < 2) return
      event.preventDefault()
      const step = event.key === 'ArrowRight' ? 1 : -1
      setActivePageId(pages[(activeIndex + step + pages.length) % pages.length].id)
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeIndex, pages, setActivePageId])

  if (!isReady || !activePage) return <LoadingState />

  const closeDialog = () => setDialog(null)
  const pageToDelete = dialog?.type === 'delete-page' ? pages.find(({ id }) => id === dialog.pageId) : undefined
  const dialogWidget = dialog && 'widgetId' in dialog ? findWidget(pages, dialog.widgetId) : null
  const workspaceMax = Math.max(DESIGN_WIDTH, columnCount * MIN_COLUMN_WIDTH)

  const pageTabs = (
    <PageTabs
      pages={pages}
      activeIndex={activeIndex}
      isEditMode={isEditMode}
      onSelect={setActivePageId}
      onAdd={() => void actions.addPage()}
      onRename={(pageId, name) => void actions.renamePage(pageId, name)}
      onDelete={(pageId) => setDialog({ type: 'delete-page', pageId })}
      onReorder={(draggedPageId, targetPageId) => void actions.reorderPages(draggedPageId, targetPageId)}
    />
  )

  return (
    <div style={{ '--workspace-max': `${workspaceMax}px` } as React.CSSProperties}>
      <Header
        pages={pages}
        isEditMode={isEditMode}
        onEditToggle={() => setIsEditMode((isOn) => !isOn)}
        onSettingsClick={() => setDialog({ type: 'settings' })}
        onAddWidget={() => setDialog({ type: 'add-widget' })}
      >
        {!isEditMode && pageTabs}
      </Header>

      <main className="workspace">
        {isEditMode ? <div className="edit-bar">{pageTabs}</div> : <Greeting />}
        {widgets.length === 0 ? (
          <div className="empty min-h-[50vh]">
            <h2 className="text-lg font-medium tracking-tight">No widgets yet</h2>
            <p className="empty-text">Add your bookmarks, tasks, calendar or anything else you want on every new tab.</p>
            <button type="button" className="btn btn-primary" onClick={() => setDialog({ type: 'add-widget' })}>
              <Plus size={14} strokeWidth={2} />
              Add your first widget
            </button>
          </div>
        ) : (
          <section key={activePage.id} className="columns-container" style={{ gap }} aria-label="Widgets">
            {columns.map((columnWidgets, column) => {
              const others = columnWidgets.filter(({ id }) => id !== draggedId)
              const dropIndex = dropTarget?.column === column ? dropTarget.index : -1

              return (
                <div key={column} className="column" style={{ gap }}>
                  {columnWidgets.map((widget, row) => (
                    <div key={widget.id} data-widget-id={widget.id}>
                      {widget.id !== draggedId && others.indexOf(widget) === dropIndex && (
                        <div className="drop-indicator h-12" style={{ marginBottom: gap }} />
                      )}
                      <WidgetCard
                        widget={widget}
                        index={row * columnCount + column}
                        {...cardActions}
                        onDragStart={startDrag}
                        onDragEnd={endDrag}
                        isDragging={widget.id === draggedId}
                        isCollapsed={draggedId !== null}
                      />
                    </div>
                  ))}
                  {dropIndex === others.length && <div className="drop-indicator h-12" />}
                </div>
              )
            })}
          </section>
        )}
      </main>

      {dialog?.type === 'add-widget' && (
        <WidgetTypeSelector
          onCancel={closeDialog}
          onSelect={(type) => {
            closeDialog()
            void actions.addWidget(activePage.id, type)
          }}
        />
      )}

      {dialog?.type === 'configure-widget' && dialogWidget && (
        <WidgetConfigModal
          widget={dialogWidget.widget}
          onCancel={closeDialog}
          onSave={(widgetId, config, title) => {
            closeDialog()
            void actions.changeWidgetConfig(widgetId, config, title)
          }}
        />
      )}

      {dialog?.type === 'move-widget' && dialogWidget && (
        <MoveWidgetDialog
          pages={pages}
          currentPageId={dialogWidget.page.id}
          onCancel={closeDialog}
          onSelect={(pageId) => {
            closeDialog()
            void actions.moveWidget(dialog.widgetId, pageId)
          }}
        />
      )}

      {dialog?.type === 'settings' && <SettingsModal onClose={closeDialog} onSettingsChange={setSettings} />}

      {pageToDelete && (
        <ConfirmDialog
          title="Delete page?"
          confirmLabel="Delete page"
          danger
          onCancel={closeDialog}
          onConfirm={() => {
            closeDialog()
            void actions.deletePage(pageToDelete.id)
          }}
        >
          “{pageToDelete.name}”
          {pageToDelete.widgets.length > 0 &&
            ` and its ${pageToDelete.widgets.length === 1 ? 'widget' : `${pageToDelete.widgets.length} widgets`}`}{' '}
          will be deleted. You can’t undo this.
        </ConfirmDialog>
      )}

      {dialog?.type === 'delete-widget' && dialogWidget && (
        <ConfirmDialog
          title="Delete widget?"
          confirmLabel="Delete widget"
          danger
          onCancel={closeDialog}
          onConfirm={() => {
            closeDialog()
            void actions.deleteWidget(dialog.widgetId)
          }}
        >
          “{dialogWidget.widget.title}” and everything in it will be deleted. You can’t undo this.
        </ConfirmDialog>
      )}
    </div>
  )
}

export default App
