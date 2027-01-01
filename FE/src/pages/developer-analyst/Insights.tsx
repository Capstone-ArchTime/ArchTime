import { aiPrivacyText } from '@/features/ai-privacy';
import { documentPending, mentorStore, questionFocus } from '@/features/mentor-store';
import { useMentorSession, useMentorPanel } from '@/features/ask-ai-context';
import DocumentNote, { DocumentScope, WholePathNote } from '@/components/ask/DocumentNote';
import MentorChips from '@/components/ask/MentorChips';
import RetryQuestion from '@/components/ask/RetryQuestion';
import { focusLabel, suggestedQuestions } from '@/features/ask-ai';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useOpenProject, useProjectParam, useSettledProject } from '@/features/useProjectParam';
import MissingWorkspaceNotice from '@/components/MissingWorkspaceNotice';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { App, Select } from 'antd';
import {
  Bot,
  Loader2,
  Send,
  Plus,
  AlertTriangle,
  History,
  Trash2,
  X
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { apiRequest } from '@/api/client';
import AssistantMessage from '@/components/chat/AssistantMessage';
import {
  describeWhen, labelCheckNote,
  type ConversationSummary,
} from '@/features/chat-history';
import { openingWorkspace, readMentorParams } from '@/features/onboarding-context';
import { getWorkspace } from '@/features/workspace-summary';
import { defineMessages, useMessages } from '@/i18n/define';
async function fetchConversations(projectId: string, signal: AbortSignal): Promise<ConversationSummary[]> {
  const res = await apiRequest<{ data?: { conversations?: ConversationSummary[] } }>(`/projects/${projectId}/chat/conversations`, { signal });
  return res.data?.conversations ?? [];
}

/** `userRole` and `isMaintainer` as the workspace list gives them; a workspace fetched alone may lack them. */
interface ProjectOption { id: string; name: string; userRole?: string; isMaintainer?: boolean }


const MSG = defineMessages({
  welcome: 'Hello! I\'m ArchTime AI, your evidence-grounded architecture assistant. Pick a workspace, then ask about its architectural changes, coupling patterns, or why specific decisions were made. I only answer from the snapshots and change evidence stored for that workspace, and I label each claim FACT, INFERENCE or UNKNOWN.',
  q1: 'What were the most important architectural changes?', q2: 'Which commits changed the most files?', q3: 'How did the dependencies change over time?', q4: 'Which modules look the most coupled?',
  n1: 'Where should I start reading this codebase?', n2: 'What does each main component do, in one line each?', n3: 'Which parts change most often, and what usually changes there?', n4: 'Which design decisions should I know before my first change?',
  switched: 'Switched workspace. Ask me anything about its architecture.', openFailed: 'Could not open this chat.', deleteTitle: 'Delete the saved chat "{title}"?', cannotUndo: 'This cannot be undone.',
  deleteChat: 'Delete chat', deleted: 'Chat deleted. How can I help you understand your architecture?', deleteFailed: 'Could not delete this chat.', wentWrong: 'Something went wrong. Please try again.',
  title: 'AI Insights', intro: "Ask about a workspace's architecture; every answer cites its evidence.", workspace: 'Workspace', noWorkspaces: 'No workspaces', choose: 'Choose a workspace',
  history: 'History', newStarted: 'New chat started. How can I help you understand your architecture?', newChat: 'New chat', saved: 'Saved chats', closeSaved: 'Close saved chats',
  loadingSaved: 'Loading saved chats…', savedFailed: 'Saved chats could not be loaded.', tryAgain: 'Try again', noSaved: 'No saved chats yet. Ask a question and it appears here.',
  messages: '{count} messages', messages_one: '1 message', deleteSaved: 'Delete saved chat: {title}', onlyYou: 'Only you can see your saved chats.',
  noProjects: 'You have no workspaces yet. {link} and let it finish mining before asking questions.', addWorkspace: 'Add a workspace', loadingWorkspaces: 'Loading workspaces',
  whatKnow: 'What do you want to know about {name}?', thisWorkspace: 'this workspace', answersFrom: 'Answers come only from its mined snapshots and evidence; each claim is labelled FACT, INFERENCE or UNKNOWN. FACT means the commit it cites exists here; check the claim itself in the evidence.', answersDocument: 'Answers about a document use only the documents chosen above, and name where in it they come from.', askDocument: 'Ask about {name}…',
  unsaved: 'This answer could not be saved to your history.', reading: 'Reading the evidence…', stop: 'Stop', askLabel: "Ask about this workspace's architecture", askPlaceholder: 'Ask about changes, coupling or decisions…',
  chooseStart: 'Choose a workspace to start', send: 'Send', uses: "Uses this workspace's snapshots and evidence.",
}, {
  welcome: 'Xin chào! Tôi là ArchTime AI, trợ lý kiến trúc dựa trên bằng chứng. Hãy chọn một không gian làm việc, rồi hỏi về các thay đổi kiến trúc, kiểu gắn kết, hoặc lý do của các quyết định. Tôi chỉ trả lời từ các ảnh chụp và bằng chứng thay đổi đã lưu cho không gian làm việc đó, và gắn nhãn mỗi khẳng định là FACT, INFERENCE hoặc UNKNOWN.',
  q1: 'Những thay đổi kiến trúc quan trọng nhất là gì?', q2: 'Commit nào thay đổi nhiều tệp nhất?', q3: 'Các phụ thuộc đã thay đổi thế nào theo thời gian?', q4: 'Module nào có vẻ gắn kết chặt nhất?',
  n1: 'Nên bắt đầu đọc mã nguồn này từ đâu?', n2: 'Mỗi thành phần chính làm gì, mỗi cái một dòng?', n3: 'Phần nào thay đổi nhiều nhất, và thường thay đổi gì?', n4: 'Cần biết quyết định thiết kế nào trước lần sửa đầu tiên?',
  switched: 'Đã đổi không gian làm việc. Hãy hỏi tôi bất cứ điều gì về kiến trúc của nó.', openFailed: 'Không mở được cuộc trò chuyện này.', deleteTitle: 'Xoá cuộc trò chuyện đã lưu "{title}"?', cannotUndo: 'Không thể hoàn tác.',
  deleteChat: 'Xoá cuộc trò chuyện', deleted: 'Đã xoá cuộc trò chuyện. Tôi có thể giúp bạn hiểu kiến trúc thế nào?', deleteFailed: 'Không xoá được cuộc trò chuyện này.', wentWrong: 'Đã có lỗi. Vui lòng thử lại.',
  title: 'Hỏi AI', intro: 'Hỏi về kiến trúc của một không gian làm việc; mọi câu trả lời đều dẫn bằng chứng.', workspace: 'Không gian làm việc', noWorkspaces: 'Chưa có không gian làm việc', choose: 'Chọn không gian làm việc',
  history: 'Lịch sử', newStarted: 'Đã bắt đầu cuộc trò chuyện mới. Tôi có thể giúp bạn hiểu kiến trúc thế nào?', newChat: 'Trò chuyện mới', saved: 'Cuộc trò chuyện đã lưu', closeSaved: 'Đóng danh sách đã lưu',
  loadingSaved: 'Đang tải các cuộc trò chuyện đã lưu…', savedFailed: 'Không tải được các cuộc trò chuyện đã lưu.', tryAgain: 'Thử lại', noSaved: 'Chưa có cuộc trò chuyện nào được lưu. Hãy đặt câu hỏi và nó sẽ xuất hiện ở đây.',
  messages: '{count} tin nhắn', deleteSaved: 'Xoá cuộc trò chuyện đã lưu: {title}', onlyYou: 'Chỉ bạn mới thấy các cuộc trò chuyện đã lưu của mình.',
  noProjects: 'Bạn chưa có không gian làm việc nào. {link} và đợi mining xong rồi hãy đặt câu hỏi.', addWorkspace: 'Thêm không gian làm việc', loadingWorkspaces: 'Đang tải không gian làm việc',
  whatKnow: 'Bạn muốn biết gì về {name}?', thisWorkspace: 'không gian làm việc này', answersFrom: 'Câu trả lời chỉ lấy từ các ảnh chụp và bằng chứng đã mining; mỗi khẳng định được gắn nhãn FACT, INFERENCE hoặc UNKNOWN. FACT nghĩa là commit được dẫn có thật ở đây; hãy tự đối chiếu nội dung với bằng chứng.', answersDocument: 'Câu trả lời về tài liệu chỉ dựa vào các tài liệu chọn ở trên và nêu rõ lấy từ chỗ nào.', askDocument: 'Hỏi về {name}…',
  unsaved: 'Không lưu được câu trả lời này vào lịch sử.', reading: 'Đang đọc bằng chứng…', stop: 'Dừng', askLabel: 'Hỏi về kiến trúc của không gian làm việc này', askPlaceholder: 'Hỏi về thay đổi, gắn kết hoặc quyết định…',
  chooseStart: 'Chọn một không gian làm việc để bắt đầu', send: 'Gửi', uses: 'Dùng các ảnh chụp và bằng chứng của không gian làm việc này.',
});
/** P2: someone who manages the workspace asks about its evolution; a member or viewer first needs to find their way in. */
const SUGGESTED_QUESTIONS = { manage: ['q1', 'q2', 'q3', 'q4'], learn: ['n1', 'n2', 'n3', 'n4'] } as const;
const suggestionsFor = (p: ProjectOption | undefined) =>
  p && (p.isMaintainer || p.userRole === 'owner' || p.userRole === 'project-maintainer') ? SUGGESTED_QUESTIONS.manage : SUGGESTED_QUESTIONS.learn;

const Insights: React.FC = () => {
  const { modal } = App.useApp();
  const m = useMessages(MSG);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const panel = useMentorPanel();
  const session = useMentorSession(selectedProjectId);
  const { messages, busy:isTyping, opening, input:inputValue, model:modelNote, conversationId } = session;
  const pending = documentPending(session), focus = questionFocus(session);
  const setInputValue = (v:string) => mentorStore.setInput(selectedProjectId,v);
  const location = useLocation();
  // A learning step opens /p/:projectId/insights?q=: that workspace is chosen and the question filled in, not sent.
  const routeProject = useProjectParam();
  const openProject = useOpenProject('/insights');
  const [opened] = useState(() => readMentorParams(location.search, routeProject));
  const [openNote, setOpenNote] = useState('');
  useSettledProject('/insights', selectedProjectId, !projectsLoading);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyStatus, setHistoryStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [historyNotice, setHistoryNotice] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const historyRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  // A question filled in from a learning step gets the cursor once the box can take it, so the learner can edit and send.
  const focusQuestion = useRef(!!opened.question);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        // The server's largest page, so a learning step's workspace is normally in it.
        const res = await apiRequest<{ data?: { projects?: ProjectOption[] } }>('/projects?limit=100', { signal: controller.signal });
        let list = res.data?.projects ?? [];
        // A step's workspace beyond that page is fetched by itself; one the learner cannot open stays out.
        if (opened.projectId && !list.some(p => p.id === opened.projectId)) {
          const one = await getWorkspace(opened.projectId, controller.signal).catch(() => null);
          if (one) list = [...list, { id: one.id, name: one.name }];
        }
        if (controller.signal.aborted) return;
        setProjects(list);
        const start = openingWorkspace(list, opened);
        setSelectedProjectId(start.projectId);
        setOpenNote(start.note);
        if (start.question && start.projectId) {
          mentorStore.setInput(start.projectId,start.question);
          focusQuestion.current = true;
        }
      } catch {
        if (!controller.signal.aborted) setProjects([]);
      } finally {
        if (!controller.signal.aborted) setProjectsLoading(false);
      }
    })();
    return () => { controller.abort(); };
  }, [opened]);


  useEffect(() => {
    if (!selectedProjectId || !focusQuestion.current) return;
    focusQuestion.current = false;
    inputRef.current?.focus();
  }, [selectedProjectId]);

  const loadHistory = useCallback((projectId: string) => {
    historyRequest.current?.abort();
    const controller = new AbortController();
    historyRequest.current = controller;
    fetchConversations(projectId, controller.signal)
      .then(list => {
        if (controller.signal.aborted) return;
        setConversations(list);
        setHistoryStatus('ready');
      })
      .catch(() => { if (!controller.signal.aborted) setHistoryStatus('error'); });
  }, []);

  useEffect(() => {
    if (selectedProjectId) loadHistory(selectedProjectId);
    return () => { historyRequest.current?.abort(); };
  }, [selectedProjectId, loadHistory, session.saves]);

  const navigate = useNavigate();
  const [initialChat] = useState(() => new URLSearchParams(location.search).get('conversation'));
  const resumed = useRef(false);
  useEffect(() => {
    if (!selectedProjectId || selectedProjectId !== routeProject || !initialChat || resumed.current || panel?.access !== 'yes') return;
    resumed.current = true;
    if (mentorStore.get(selectedProjectId).conversationId !== initialChat)
      void mentorStore.open(selectedProjectId,initialChat).then(ok => { if (!ok) setHistoryNotice(m('openFailed')); });
  },[initialChat,selectedProjectId,routeProject,panel?.access,m]);

  useEffect(() => {
    if (selectedProjectId !== routeProject || !selectedProjectId || opening || (initialChat && !resumed.current)) return;
    const params = new URLSearchParams(location.search);
    if (mentorStore.get(selectedProjectId).opening || params.get('conversation') === conversationId) return;
    if (conversationId) params.set('conversation',conversationId);
    else params.delete('conversation');
    navigate({search:params.toString()}, {replace:true, state:location.state});
  }, [selectedProjectId,routeProject,conversationId,opening,initialChat,location.search,location.state,navigate]);
  const resetConversation = (text:string) => {
    mentorStore.reset(selectedProjectId);
    setHistoryNotice('');
    setOpenNote(text);
  };
  const handleProjectChange = (projectId:string) => openProject(projectId);
  const openConversation = async (summary:ConversationSummary) => {
    if (isTyping || opening || !selectedProjectId) return;
    setHistoryNotice('');
    if (await mentorStore.open(selectedProjectId,summary.id)) setHistoryOpen(false);
    else setHistoryNotice(m('openFailed'));
  };
  const handleSend = async (query:string) => {
    if (!canChat) return;
    await mentorStore.send(selectedProjectId,query);
    inputRef.current?.focus();
  };

  /** Puts a saved chat back on screen; asking again continues it. */

  // The same confirmation dialog as the rest of the app (the browser's own confirm box looked and behaved differently).
  const removeConversation = (summary: ConversationSummary) => {
    if (!selectedProjectId) return;
    const projectId = selectedProjectId;
    modal.confirm({
      title: m('deleteTitle', { title: summary.title }),
      content: m('cannotUndo'),
      okText: m('deleteChat'),
      okButtonProps: { danger: true },
      onOk: async () => {
        setHistoryNotice('');
        try {
          await apiRequest(`/projects/${projectId}/chat/conversations/${summary.id}`, { method: 'DELETE' });
          setConversations(prev => prev.filter(c => c.id !== summary.id));
          if (summary.id === conversationId) resetConversation(m('deleted'));
        } catch (error) {
          setHistoryNotice(error instanceof Error ? error.message : m('deleteFailed'));
        }
      },
    });
  };


  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Enter that ends a word being composed (Vietnamese, Japanese input) is not a send.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSend(inputValue);
    }
  };

  const noProjects = !projectsLoading && projects.length === 0;
  const canChat = !!selectedProjectId && !noProjects && panel?.projectId === selectedProjectId && panel?.access === 'yes';
  const workspaceName = projects.find(p => p.id === selectedProjectId)?.name;
  // A chat holding only the greeting shows a start screen (what to ask) instead of a long greeting bubble.
  const fresh = !messages.length && !isTyping;
  const time = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const pill = 'flex h-9 items-center gap-2 rounded-full border px-4 text-sm transition-colors disabled:cursor-not-allowed';

  return (
    <DashboardLayout>
      <div className="max-w-[1200px] mx-auto flex h-full min-h-[560px] flex-col gap-5">

        <header className="shrink-0 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-3xl font-bold tracking-tight text-[var(--at-text)]">{m('title')}</h2>
            <p className="mt-2 text-sm text-[var(--at-muted)]">{m('intro')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label={m('workspace')} className="min-w-56" showSearch optionFilterProp="label"
              value={selectedProjectId || undefined} onChange={handleProjectChange} loading={projectsLoading}
              disabled={projectsLoading || noProjects} placeholder={noProjects ? m('noWorkspaces') : m('choose')}
              options={projects.map(p => ({ value: p.id, label: p.name }))} />
            <button type="button" onClick={() => setHistoryOpen(open => !open)} aria-expanded={historyOpen} aria-controls="chat-history" disabled={!canChat}
              className={`${pill} ${historyOpen ? 'border-[var(--at-link)]/50 bg-[var(--at-panel-2)] text-[var(--at-text)]' : 'border-[var(--at-line)] text-[var(--at-muted)] hover:text-[var(--at-text)] hover:bg-[var(--at-panel-2)]'}`}>
              <History size={15} aria-hidden="true" />{m('history')}{conversations.length > 0 ? ` (${conversations.length})` : ''}
            </button>
            <button type="button" onClick={() => resetConversation(m('newStarted'))} disabled={!canChat}
              className={`${pill} border-[var(--at-line)] text-[var(--at-text)] hover:bg-[var(--at-panel-2)]`}>
              <Plus size={15} aria-hidden="true" />{m('newChat')}
            </button>
          </div>
        </header>
        <MissingWorkspaceNotice />
        {openNote && <p role="status" className="-mt-2 text-xs text-[var(--at-warn)]">{openNote}</p>}

        <div className="relative flex min-h-0 flex-1 overflow-hidden rounded-2xl border border-[var(--at-line)] bg-[var(--at-solid)]">

          {/* Saved chats */}
          {historyOpen && (
            <aside id="chat-history" aria-label={m('saved')}
              className="absolute inset-y-0 left-0 z-20 flex w-72 max-w-full shrink-0 flex-col min-h-0 border-r border-[var(--at-line)] bg-[var(--at-solid)] md:static md:z-auto">
              <div className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-[var(--at-line)]">
                <h3 className="text-sm font-semibold text-[var(--at-text)]">{m('saved')}</h3>
                <button type="button" onClick={() => setHistoryOpen(false)} aria-label={m('closeSaved')}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--at-muted)] hover:bg-[var(--at-panel-2)] hover:text-[var(--at-text)]">
                  <X size={14} />
                </button>
              </div>

              {historyNotice && <p role="alert" className="shrink-0 px-4 py-2 text-xs text-[var(--at-danger-text)] bg-[var(--at-danger)]/10 border-b border-[var(--at-danger)]/30">{historyNotice}</p>}

              <div className="flex-1 overflow-y-auto min-h-0 py-1">
                {historyStatus === 'loading' && (
                  <p className="px-4 py-4 text-xs text-[var(--at-muted)] flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> {m('loadingSaved')}</p>
                )}
                {historyStatus === 'error' && (
                  <div className="px-4 py-4 text-xs text-[var(--at-muted)] space-y-2">
                    <p>{m('savedFailed')}</p>
                    <button type="button" onClick={() => { setHistoryStatus('loading'); loadHistory(selectedProjectId); }}
                      className="rounded-full border border-[var(--at-line)] px-3 py-1.5 text-[var(--at-link)] hover:bg-[var(--at-panel-2)]">{m('tryAgain')}</button>
                  </div>
                )}
                {historyStatus === 'ready' && conversations.length === 0 && (
                  <p className="px-4 py-4 text-xs text-[var(--at-muted)] leading-relaxed">{m('noSaved')}</p>
                )}
                {historyStatus === 'ready' && conversations.length > 0 && (
                  <ul>
                    {conversations.map(conversation => {
                      const current = conversation.id === conversationId;
                      return (
                        <li key={conversation.id} className={`group mx-2 flex items-stretch rounded-lg ${current ? 'bg-[var(--at-panel-2)]' : 'hover:bg-[var(--at-panel)]'}`}>
                          <button type="button" onClick={() => void openConversation(conversation)} disabled={isTyping || opening} aria-current={current ? 'true' : undefined}
                            className="flex-1 min-w-0 text-left px-3 py-2.5 disabled:opacity-60">
                            <span className="block text-sm text-[var(--at-text)] truncate">{conversation.title}</span>
                            <span className="block mt-0.5 at-caption text-[var(--at-muted)]">{describeWhen(conversation.updatedAt)} · {m('messages', { count: conversation.messageCount })}</span>
                          </button>
                          <button type="button" onClick={() => removeConversation(conversation)} aria-label={m('deleteSaved', { title: conversation.title })}
                            className="shrink-0 w-9 flex items-center justify-center rounded-lg text-[var(--at-muted)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-[var(--at-danger)]">
                            <Trash2 size={14} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <p className="shrink-0 px-4 py-3 border-t border-[var(--at-line)] at-caption text-[var(--at-muted)]">{m('onlyYou')}</p>
            </aside>
          )}

          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            <div className="flex flex-wrap gap-2 px-4"><MentorChips projectId={selectedProjectId} /><DocumentScope projectId={selectedProjectId} /><DocumentNote projectId={selectedProjectId} /></div>
            <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 min-h-0" aria-live="polite">
              {noProjects && (
                <div className="mx-auto max-w-xl rounded-xl border border-[var(--at-warn)]/30 bg-[var(--at-warn)]/10 p-4 text-sm text-[var(--at-warn)]">
                  {m.rich('noProjects', { link: <Link key="l" to="/projects" className="underline">{m('addWorkspace')}</Link> })}
                </div>
              )}
              {!canChat && (panel?.access==='no' || panel?.access==='error') && <p role="status" className="p-4">{panel.access==='no' ? (m.language==='vi'?'Bạn không có quyền hỏi AI Mentor trong dự án này.':'You do not have permission to ask AI Mentor in this workspace.') : <button onClick={panel.retryAccess}>{m('tryAgain')}</button>}</p>}
              {fresh && !canChat && !noProjects && panel?.access==='loading' && <div className="flex h-full items-center justify-center"><Loader2 size={20} className="animate-spin text-[var(--at-link)]" aria-label={m('loadingWorkspaces')} /></div>}

              {fresh && canChat ? (
                <div className="flex min-h-full flex-col items-center justify-center text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--at-panel-2)] text-[var(--at-link)]"><Bot size={20} aria-hidden="true" /></span>
                  <h3 className="mt-4 text-xl font-semibold text-[var(--at-text)]">{m('whatKnow', { name: workspaceName ?? m('thisWorkspace') })}</h3>
                  <p className="mt-2 max-w-md text-sm text-[var(--at-muted)]">{m(focus?.fileId ? 'answersDocument' : 'answersFrom')}</p>
                  <div className="mt-6 grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2">
                    {(focus?.fileId ? suggestedQuestions(focus, m.language === 'vi' ? 'vi' : 'en') : suggestionsFor(projects.find(p => p.id === selectedProjectId)).map(q => m(q))).map(question => (
                      <button key={question} type="button" onClick={() => void handleSend(question)} disabled={isTyping || opening || pending || !canChat}
                        className="rounded-xl border border-[var(--at-line)] px-4 py-3 text-left text-sm text-[var(--at-text)] transition-colors hover:border-[var(--at-link)]/40 hover:bg-[var(--at-panel-2)]">
                        {question}
                      </button>
                    ))}
                  </div>
                </div>
              ) : !fresh && (
                <div className="mx-auto max-w-3xl space-y-6">
                  <AnimatePresence>
                    {messages.map((message, index) => {
                      const user = message.role === 'user';
                      return (
                        <motion.div key={message.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                          className={`flex gap-3 ${user ? 'justify-end' : ''}`}>
                          {!user && (
                            <span className={`mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${message.isError ? 'bg-[var(--at-danger)]/20' : 'bg-[var(--at-panel-2)]'}`}>
                              {message.isError ? <AlertTriangle size={13} className="text-[var(--at-danger)]" /> : <Bot size={13} className="text-[var(--at-link)]" />}
                            </span>
                          )}
                          <div className={`flex max-w-[85%] flex-col ${user ? 'items-end' : 'min-w-0'}`}>
                            <div className={`rounded-2xl px-4 py-3 ${user
                              ? 'rounded-br-md border border-[var(--at-line)] bg-[var(--at-panel-2)]'
                              : message.isError ? 'border border-[var(--at-danger)]/30 bg-[var(--at-danger)]/10' : 'rounded-tl-md border border-[var(--at-line)] bg-[var(--at-panel)]'}`}>
                              {!user && !message.isError
                                ? <AssistantMessage content={message.content} evidence={message.evidence} sources={message.documentSources} asked={messages[index - 1]?.focus} projectId={selectedProjectId} />
                                : <p className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${message.isError ? 'text-[var(--at-danger-text)]' : 'text-[var(--at-text)]'}`}>{message.focus && <span className="block text-xs opacity-80">{focusLabel(message.focus)}</span>}{message.shown ?? message.content}</p>}
                            </div>
                            <WholePathNote document={message.document} />
                            <p className="mt-1 px-1 at-caption text-[var(--at-muted)]">
                              {time(message.timestamp)}{labelCheckNote(message.labelCheck) ? ` · ${labelCheckNote(message.labelCheck)}` : ''}
                            </p>
                            {message.isError && message.retryAt !== undefined && !isTyping && index === messages.length - 1 && <RetryQuestion projectId={selectedProjectId} at={message.retryAt} />}
                            {message.unsaved && <p role="status" className="px-1 at-caption text-[var(--at-warn)]">{m('unsaved')}</p>}
                          </div>
                        </motion.div>
                      );
                    })}
                  </AnimatePresence>

                  {isTyping && (
                    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex gap-3">
                      <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--at-panel-2)]"><Bot size={13} className="text-[var(--at-link)]" /></span>
                      <div className="flex items-center gap-2 rounded-2xl rounded-tl-md border border-[var(--at-line)] bg-[var(--at-panel)] px-4 py-3 text-sm text-[var(--at-muted)]">
                        <Loader2 size={14} className="animate-spin text-[var(--at-link)]" /> {m('reading')}
                        <button type="button" onClick={() => { mentorStore.cancel(selectedProjectId); requestAnimationFrame(() => inputRef.current?.focus()); }} className="text-xs text-[var(--at-link)] underline">{m('stop')}</button>
                      </div>
                    </motion.div>
                  )}
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input */}
            <div className="shrink-0 border-t border-[var(--at-line)] px-4 py-4 sm:px-6">
              <div className="mx-auto max-w-3xl">
                <div className="flex items-center gap-2 rounded-full border border-[var(--at-line)] bg-[var(--at-panel)] pl-5 pr-1.5 focus-within:border-[var(--at-link)]">
                  <input
                    ref={inputRef}
                    type="text"
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    onKeyDown={handleKeyDown}
                    maxLength={4000}
                    aria-label={m('askLabel')}
                    placeholder={canChat ? focus?.fileId ? m('askDocument', { name: focus.name }) : m('askPlaceholder') : m('chooseStart')}
                    className="h-12 min-w-0 flex-1 bg-transparent text-sm text-[var(--at-text)] outline-none focus-visible:outline-none placeholder:text-[var(--at-muted)]"
                    disabled={isTyping || opening || !canChat}
                  />
                  <button type="button" onClick={() => void handleSend(inputValue)} aria-label={m('send')}
                    disabled={!inputValue.trim() || isTyping || opening || pending || !canChat}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--at-fill)] text-[var(--at-on-fill)] transition-colors hover:bg-[var(--at-fill-hover)]">
                    <Send size={15} aria-hidden="true" />
                  </button>
                </div>
                <p className="mt-2 text-center at-caption text-[var(--at-muted)]">
                  {m('uses')}
                  {' '}{aiPrivacyText(modelNote)}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default Insights;
