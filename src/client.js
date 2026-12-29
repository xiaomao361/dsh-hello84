import { createHostBridge, normalizeSessions, selectActivity } from './host-bridge.js'
import { mountHello84 } from './desktop.js'

const FRAME = 'conversation.hero.frame'
const UTILITIES = 'conversation.session.header.utilities'
const INPUT_LEFT = 'conversation.input.left'

function isMainSession(info) {
  return (info?.retainedBy?.mainView ?? 0) > 0
}

function selectFailedEnding(chat) {
  const timeline = chat?.timeline
  const turn = timeline?.turnOrder?.at?.(-1)
  const reason = timeline?.turns?.get?.(turn)?.end?.data?.reason
  return reason?.kind === 'error' || reason?.kind === 'interrupted'
}

function selectSessionState(session) {
  if (session?.promptError || session?.openState === 'error') return 'error'
  if (session?.running === true) return 'busy'
  if (session?.openState === 'open' && session?.running === false) return 'idle'
  return 'unknown'
}

window.__ModuleLoader__.load({
  id: 'dsh-hello84',
  factory(require) {
    const React = require('react')
    return {
      name: 'dsh-hello84',
      inject: ['slots', 'uiWorkspace'],
      apply(ctx) {
        const navigation = ctx.get?.('uiWorkspace')
        const bridge = createHostBridge(window, {
          chat: null,
          openSession: id => navigation?.openSession?.(id),
        })
        const widget = mountHello84(window, bridge, __HELLO84_CSS__)

        const snapshot = v => v
        const absent = () => undefined
        const noChat = select => select(undefined)

        // Subscribe to host session catalog if available
        ctx.inject?.(['uiSession', 'sessions', 'workspaces'], scope => {
          scope.effect(() => {
            const sessionsStore = scope.get('sessions')?.list
            const workspacesStore = scope.get('workspaces')?.list
            const statusesStore = scope.get('uiSession:sessionStatus') ?? scope.get('uiSession')?.sessionStatus
            if (!sessionsStore || !workspacesStore || !statusesStore) return
            function syncCatalog() {
              const list = sessionsStore.getSnapshot()
              const workspaces = workspacesStore.getSnapshot()
              const statuses = statusesStore.getSnapshot()
              const rows = normalizeSessions(list, workspaces, statuses)
              bridge.update({ sessions: rows })
            }
            const releases = [sessionsStore, workspacesStore, statusesStore].map(s => s.subscribe(syncCatalog))
            syncCatalog()
            return () => { for (const r of releases) r() }
          })
        })

        function HeaderObserver({ sessionId, useSession, useSessions, useWorkspaces, useSessionStatus, useChat, useProjection }) {
          const state = useSession(selectSessionState) ?? 'unknown'
          const catalog = useSessions(snapshot)
          const workspaces = useWorkspaces(snapshot)
          const statuses = useSessionStatus(snapshot)
          // DSH 0.4 replaces the top-level snapshot on each publication, even
          // when a text delta preserves order, nodes, timeline and activity.
          const chat = useChat(snapshot) ?? (useChat === noChat ? undefined : null)
          const activity = state === 'busy' ? selectActivity(chat) : null
          const endedInError = selectFailedEnding(chat)
          const canRetry = useProjection?.('conversationContinuation', v => v != null) ?? false

          const waiting = Boolean(statuses?.get?.(sessionId)?.pendingInteraction)
          const status = waiting ? 'waiting' : state === 'busy' ? activity : (endedInError || canRetry) ? 'error' : state === 'unknown' ? 'idle' : state
          const row = catalog?.byId?.[sessionId]
          const title = row?.title || row?.displayTitle || ''
          const sessions = React.useMemo(() => normalizeSessions(catalog, workspaces, statuses), [catalog, workspaces, statuses])

          React.useLayoutEffect(() => () => {
            if (bridge.getSnapshot().sessionId === sessionId) {
              bridge.update({ sessionId: null, status: 'idle', sessionTitle: '', chat: null })
            }
          }, [sessionId])

          React.useLayoutEffect(() => {
            bridge.update({
              chat,
              status,
              sessionId,
              sessionTitle: title,
              ...(catalog ? { sessions } : {}),
            })
          }, [status, sessionId, title, chat, sessions, catalog])

          return null
        }

        function UtilitySlot(props) {
          const hasChat = typeof props.useChat === 'function'
          const hasCatalog = Boolean(props.useSessions && props.useWorkspaces)
          const main = props.useSessionRetainInfo?.(isMainSession) ?? true
          if (!props.sessionId || !main) return null
          return React.createElement(HeaderObserver, {
            ...props,
            key: `${hasChat}:${hasCatalog}:${props.sessionId}`,
            useChat: hasChat ? props.useChat : noChat,
            useSessions: hasCatalog ? props.useSessions : absent,
            useWorkspaces: hasCatalog ? props.useWorkspaces : absent,
          })
        }

        function InputObserver({ sessionId, useSessionRetainInfo, useInput, inputActions }) {
          const main = useSessionRetainInfo?.(isMainSession) ?? true
          const input = useInput?.(snapshot)
          const latestInput = React.useRef(input)
          React.useLayoutEffect(() => { latestInput.current = input }, [input])
          React.useLayoutEffect(() => {
            if (!inputActions || !main) return
            return bridge.setInputController({
              sessionId,
              getDraft: () => latestInput.current?.draft ?? '',
              getDraftRev: () => latestInput.current?.draftRev,
              captureInsertion: inputActions.captureInsertion,
              insertText: inputActions.insertText,
              submit: inputActions.submit,
            })
          }, [main, sessionId, inputActions])
          return null
        }

        function HeroObserver({ hero, children }) {
          React.useLayoutEffect(() => {
            if (hero) bridge.update({ status: 'idle', sessionId: null, sessionTitle: '主界面', chat: null })
          }, [hero])
          return children ?? null
        }

        ctx.slots.inject(UTILITIES, () => ctx.slots.register({ name: UTILITIES, id: 'hello84-observer' }, UtilitySlot))
        ctx.slots.inject(INPUT_LEFT, () => ctx.slots.register({ name: INPUT_LEFT, id: 'hello84-input' }, InputObserver))
        ctx.slots.inject(FRAME, () => ctx.slots.register({ name: FRAME, id: 'hello84-hero' }, HeroObserver))

        ctx.effect(() => () => {
          widget.destroy()
        })
      },
    }
  },
})
