'use client'

import Image from 'next/image'
import {
  ArrowUp,
  AudioLines,
  CalendarDays,
  Camera,
  CameraOff,
  Check,
  CheckCheck,
  ChevronRight,
  CircleHelp,
  Clock3,
  Copy,
  Download,
  FileText,
  Hand,
  Headphones,
  Link2,
  LockKeyhole,
  Maximize2,
  MessageCircle,
  Mic,
  MicOff,
  MonitorUp,
  MoreHorizontal,
  Paperclip,
  PhoneOff,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Smile,
  Sparkles,
  Users,
  Wifi,
  X,
} from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { Brand } from './brand'

type Message = {
  id: number
  author: 'them' | 'me'
  text?: string
  time: string
  attachment?: {
    name: string
    size: string
  }
}

type PanelTab = 'chat' | 'details'

const initialMessages: Message[] = [
  {
    id: 1,
    author: 'them',
    text: '陈默，下午好！新首页的方案我看过了，整体方向很清晰。',
    time: '14:32',
  },
  {
    id: 2,
    author: 'me',
    text: '下午好！我想重点聊聊首屏的信息层级，以及新用户第一次进入时的引导。',
    time: '14:34',
  },
  {
    id: 3,
    author: 'them',
    attachment: { name: 'Pair_首页提案_v3.txt', size: '2.4 KB' },
    time: '14:36',
  },
  {
    id: 4,
    author: 'them',
    text: '这是最新版，我把你提到的两个使用场景也补进去了。',
    time: '14:36',
  },
  {
    id: 5,
    author: 'me',
    text: '收到了，我们从首屏开始看吧。',
    time: '14:38',
  },
]

const quickReplies = ['收到，谢谢', '我赞同这个想法', '稍等，我看一下']

function formatDuration(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  return [hours, minutes, seconds]
    .map((value) => value.toString().padStart(2, '0'))
    .join(':')
}

function formatFileSize(size: number) {
  if (size < 1024 * 1024) {
    return `${Math.max(1, Math.round(size / 1024))} KB`
  }

  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function ControlButton({
  label,
  children,
  onClick,
  active = false,
  danger = false,
  pressed,
}: {
  label: string
  children: ReactNode
  onClick: () => void
  active?: boolean
  danger?: boolean
  pressed?: boolean
}) {
  return (
    <div className="control-item">
      <button
        type="button"
        className={`control-button${active ? ' is-active' : ''}${danger ? ' is-danger' : ''}`}
        aria-label={label}
        aria-pressed={pressed}
        title={label}
        onClick={onClick}
      >
        {children}
      </button>
      <span>{label}</span>
    </div>
  )
}

export function MeetingRoom() {
  const [elapsed, setElapsed] = useState(24 * 60 + 36)
  const [micOn, setMicOn] = useState(true)
  const [cameraOn, setCameraOn] = useState(true)
  const [isSharing, setIsSharing] = useState(false)
  const [handRaised, setHandRaised] = useState(false)
  const [activeTab, setActiveTab] = useState<PanelTab>('chat')
  const [mobileChatOpen, setMobileChatOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>(initialMessages)
  const [draft, setDraft] = useState('')
  const [quickRepliesOpen, setQuickRepliesOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [toast, setToast] = useState('')
  const [showEndConfirm, setShowEndConfirm] = useState(false)
  const [ended, setEnded] = useState(false)
  const videoStageRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const messageListRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsed((value) => value + 1)
    }, 1000)

    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!toast) return

    const timer = window.setTimeout(() => setToast(''), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    const list = messageListRef.current
    if (list) {
      list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' })
    }
  }, [messages, activeTab])

  function showToast(message: string) {
    setToast(message)
  }

  async function copyInvite() {
    const invite = `${window.location.origin}${window.location.pathname}?room=pair-721-836`

    try {
      await navigator.clipboard.writeText(invite)
      showToast('会议链接已复制')
    } catch {
      showToast('会议号：pair-721-836')
    }
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else {
        await videoStageRef.current?.requestFullscreen()
      }
    } catch {
      showToast('当前浏览器暂不支持全屏模式')
    }
  }

  function sendMessage(event?: FormEvent) {
    event?.preventDefault()
    const text = draft.trim()
    if (!text) return

    setMessages((current) => [
      ...current,
      {
        id: Date.now(),
        author: 'me',
        text,
        time: new Date().toLocaleTimeString('zh-CN', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }),
      },
    ])
    setDraft('')
    setQuickRepliesOpen(false)
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      sendMessage()
    }
  }

  function downloadAttachment(name: string) {
    const content = `Pair 首页体验提案 v3\n\n01. 首屏信息层级\n聚焦核心价值，减少首屏干扰。\n\n02. 新用户引导\n用三个步骤帮助用户开启第一次会议。\n\n03. 后续计划\n完成可用性测试并收敛视觉方案。\n`
    const url = URL.createObjectURL(
      new Blob([content], { type: 'text/plain;charset=utf-8' })
    )
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    URL.revokeObjectURL(url)
    showToast('附件已开始下载')
  }

  function openDetails() {
    setActiveTab('details')
    setMobileChatOpen(true)
    setMoreOpen(false)
  }

  function rejoinMeeting() {
    setEnded(false)
    setShowEndConfirm(false)
    setElapsed(0)
    setMicOn(true)
    setCameraOn(true)
    setIsSharing(false)
    setHandRaised(false)
  }

  if (ended) {
    return (
      <main className="ended-screen">
        <div className="ended-brand">
          <Brand />
        </div>
        <section className="ended-card">
          <div className="ended-icon">
            <Check size={30} strokeWidth={2.2} />
          </div>
          <span className="ended-eyebrow">MEETING COMPLETE</span>
          <h1>会议已结束</h1>
          <p>你和林知夏的会议时长为 {formatDuration(elapsed)}</p>
          <div className="ended-summary">
            <div>
              <span>会议主题</span>
              <strong>产品体验评审</strong>
            </div>
            <div>
              <span>会议类型</span>
              <strong>1V1 私人会议</strong>
            </div>
            <div>
              <span>聊天记录</span>
              <strong>{messages.length} 条消息</strong>
            </div>
          </div>
          <button
            type="button"
            className="primary-button"
            onClick={rejoinMeeting}
          >
            <RotateCcw size={18} />
            重新加入会议
          </button>
          <button type="button" className="text-button" onClick={copyInvite}>
            <Copy size={16} />
            复制会议链接
          </button>
        </section>
        <p className="ended-footer">每一次专注对话，都让想法更进一步。</p>
        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </main>
    )
  }

  return (
    <div className="meeting-shell">
      <header className="topbar">
        <div className="topbar-left">
          <Brand />
          <span className="topbar-divider" />
          <div className="meeting-heading">
            <div className="meeting-heading-meta">
              <LockKeyhole size={12} />
              私人会议
            </div>
            <h1>产品体验评审</h1>
          </div>
        </div>
        <div className="topbar-right">
          <div className="connection-status">
            <Wifi size={16} />
            <span>网络良好</span>
          </div>
          <span className="topbar-divider short" />
          <button
            type="button"
            className="topbar-icon"
            aria-label="帮助"
            title="帮助"
            onClick={() =>
              showToast('快捷键：Enter 发送消息，Shift + Enter 换行')
            }
          >
            <CircleHelp size={20} />
          </button>
          <button
            type="button"
            className="topbar-icon mobile-chat-trigger"
            aria-label="打开聊天"
            title="打开聊天"
            onClick={() => setMobileChatOpen(true)}
          >
            <MessageCircle size={20} />
            <span />
          </button>
          <div className="profile-avatar">
            <Image
              src="/images/local-participant.jpg"
              alt="陈默"
              width={38}
              height={38}
            />
            <span />
          </div>
        </div>
      </header>

      <main className="meeting-workspace">
        <section className="meeting-column" aria-label="视频会议">
          <div
            className={`video-stage${isSharing ? ' is-sharing' : ''}`}
            ref={videoStageRef}
          >
            {isSharing ? (
              <div className="share-screen">
                <div className="share-topline">
                  <Brand compact />
                  <span>PAIR / PRODUCT EXPERIENCE</span>
                  <span>2026</span>
                </div>
                <div className="share-content">
                  <span className="share-kicker">THE NEXT CHAPTER</span>
                  <h2>
                    让每一次沟通，
                    <br />
                    都更专注。
                  </h2>
                  <p>Pair 首页体验升级方案</p>
                  <div className="share-tags">
                    <span>清晰</span>
                    <span>高效</span>
                    <span>以人为本</span>
                  </div>
                </div>
                <div className="share-footer">
                  <span>产品体验评审</span>
                  <span>01 / 06</span>
                </div>
              </div>
            ) : (
              <Image
                className="remote-video"
                src="/images/remote-participant.jpg"
                alt="林知夏的视频画面"
                fill
                priority
                sizes="(max-width: 900px) 100vw, calc(100vw - 450px)"
              />
            )}
            <div className="video-vignette" />

            <div className="video-topline">
              <div className="live-pill">
                <span className="live-dot" />
                <span>会议进行中</span>
                <span className="pill-divider" />
                <span className="duration">{formatDuration(elapsed)}</span>
              </div>
              {isSharing && (
                <div className="sharing-pill">
                  <MonitorUp size={15} />
                  你正在共享屏幕
                </div>
              )}
              <button
                type="button"
                className="video-icon-button"
                aria-label="切换全屏"
                title="切换全屏"
                onClick={toggleFullscreen}
              >
                <Maximize2 size={18} />
              </button>
            </div>

            {!isSharing && (
              <div className="speaking-indicator">
                <span className="audio-bars" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                林知夏正在说话
              </div>
            )}

            <div className={`self-view${!cameraOn ? ' camera-off' : ''}`}>
              {cameraOn ? (
                <Image
                  src="/images/local-participant.jpg"
                  alt="我的视频画面"
                  fill
                  sizes="220px"
                />
              ) : (
                <div className="camera-off-state">
                  <span>陈</span>
                  <small>摄像头已关闭</small>
                </div>
              )}
              <div className="self-view-shade" />
              <div className="self-label">
                <span>我</span>
                {!micOn && <MicOff size={13} />}
              </div>
              {handRaised && (
                <div className="raised-hand" title="已举手">
                  <Hand size={15} />
                </div>
              )}
            </div>

            <div className="participant-caption">
              <div className="participant-avatar">
                <Image
                  src="/images/remote-participant.jpg"
                  alt=""
                  width={42}
                  height={42}
                />
              </div>
              <div>
                <strong>林知夏</strong>
                <span>产品设计师</span>
              </div>
              <div className="caption-audio">
                <AudioLines size={18} />
              </div>
            </div>
          </div>

          <div className="control-bar">
            <button
              type="button"
              className="copy-link-button"
              onClick={copyInvite}
            >
              <Link2 size={17} />
              <span>复制会议链接</span>
            </button>

            <div className="meeting-controls">
              <ControlButton
                label={micOn ? '静音' : '取消静音'}
                active={!micOn}
                pressed={!micOn}
                onClick={() => setMicOn((value) => !value)}
              >
                {micOn ? <Mic size={21} /> : <MicOff size={21} />}
              </ControlButton>
              <ControlButton
                label={cameraOn ? '关闭视频' : '开启视频'}
                active={!cameraOn}
                pressed={!cameraOn}
                onClick={() => setCameraOn((value) => !value)}
              >
                {cameraOn ? <Camera size={21} /> : <CameraOff size={21} />}
              </ControlButton>
              <ControlButton
                label={isSharing ? '停止共享' : '共享屏幕'}
                active={isSharing}
                pressed={isSharing}
                onClick={() => {
                  setIsSharing((value) => !value)
                  setMoreOpen(false)
                }}
              >
                <MonitorUp size={21} />
              </ControlButton>
              <ControlButton
                label={handRaised ? '放下手' : '举手'}
                active={handRaised}
                pressed={handRaised}
                onClick={() => {
                  setHandRaised((value) => !value)
                  showToast(handRaised ? '已放下手' : '已举手，对方会看到提示')
                }}
              >
                <Hand size={21} />
              </ControlButton>
              <div className="more-control">
                <ControlButton
                  label="更多"
                  active={moreOpen}
                  onClick={() => setMoreOpen((value) => !value)}
                >
                  <MoreHorizontal size={22} />
                </ControlButton>
                {moreOpen && (
                  <div className="more-menu">
                    <button type="button" onClick={openDetails}>
                      <Settings2 size={17} />
                      会议设置
                      <ChevronRight size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void copyInvite()
                        setMoreOpen(false)
                      }}
                    >
                      <Copy size={17} />
                      复制邀请链接
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void toggleFullscreen()
                        setMoreOpen(false)
                      }}
                    >
                      <Maximize2 size={17} />
                      进入全屏
                    </button>
                  </div>
                )}
              </div>
              <ControlButton
                label="结束会议"
                danger
                onClick={() => setShowEndConfirm(true)}
              >
                <PhoneOff size={22} />
              </ControlButton>
            </div>

            <button
              type="button"
              className="settings-button"
              onClick={openDetails}
            >
              <Settings2 size={17} />
              <span>会议设置</span>
            </button>
          </div>
        </section>

        {mobileChatOpen && (
          <button
            type="button"
            className="chat-backdrop"
            aria-label="关闭聊天面板"
            onClick={() => setMobileChatOpen(false)}
          />
        )}

        <aside className={`chat-panel${mobileChatOpen ? ' mobile-open' : ''}`}>
          <div className="chat-panel-header">
            <div>
              <span className="panel-eyebrow">MEETING SPACE</span>
              <h2>会议空间</h2>
            </div>
            <div className="participants-stack" aria-label="2 位参会者">
              <span className="mini-avatar remote">
                <Image
                  src="/images/remote-participant.jpg"
                  alt="林知夏"
                  width={31}
                  height={31}
                />
              </span>
              <span className="mini-avatar local">
                <Image
                  src="/images/local-participant.jpg"
                  alt="陈默"
                  width={31}
                  height={31}
                />
              </span>
              <span className="participant-count">2</span>
            </div>
            <button
              type="button"
              className="mobile-panel-close"
              aria-label="关闭面板"
              onClick={() => setMobileChatOpen(false)}
            >
              <X size={20} />
            </button>
          </div>

          <div className="panel-tabs" role="tablist" aria-label="会议空间面板">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'chat'}
              className={activeTab === 'chat' ? 'active' : ''}
              onClick={() => setActiveTab('chat')}
            >
              <MessageCircle size={17} />
              聊天
              <span className="tab-notification" />
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'details'}
              className={activeTab === 'details' ? 'active' : ''}
              onClick={() => setActiveTab('details')}
            >
              <Users size={17} />
              会议详情
            </button>
          </div>

          {activeTab === 'chat' ? (
            <>
              <div className="encryption-note">
                <ShieldCheck size={15} />
                消息仅保留在本次会议中
              </div>
              <div
                className="message-list"
                ref={messageListRef}
                aria-live="polite"
              >
                <div className="date-separator">
                  <span />
                  今天 14:30
                  <span />
                </div>
                {messages.map((message) => (
                  <article
                    className={`message ${message.author}`}
                    key={message.id}
                  >
                    {message.author === 'them' && (
                      <Image
                        className="message-avatar"
                        src="/images/remote-participant.jpg"
                        alt="林知夏"
                        width={32}
                        height={32}
                      />
                    )}
                    <div className="message-content">
                      <div className="message-meta">
                        <strong>
                          {message.author === 'me' ? '我' : '林知夏'}
                        </strong>
                        <span>{message.time}</span>
                        {message.author === 'me' && <CheckCheck size={14} />}
                      </div>
                      {message.text && (
                        <div className="message-bubble">{message.text}</div>
                      )}
                      {message.attachment && (
                        <div className="attachment-card">
                          <div className="file-icon">
                            <FileText size={22} />
                          </div>
                          <div className="file-info">
                            <strong>{message.attachment.name}</strong>
                            <span>{message.attachment.size} · 会议附件</span>
                          </div>
                          <button
                            type="button"
                            aria-label={`下载 ${message.attachment.name}`}
                            title="下载附件"
                            onClick={() =>
                              downloadAttachment(
                                message.attachment?.name ?? '会议附件.txt'
                              )
                            }
                          >
                            <Download size={17} />
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>

              <div className="composer-area">
                {quickRepliesOpen && (
                  <div className="quick-replies">
                    <span>快捷回复</span>
                    {quickReplies.map((reply) => (
                      <button
                        type="button"
                        key={reply}
                        onClick={() => {
                          setDraft(reply)
                          setQuickRepliesOpen(false)
                        }}
                      >
                        {reply}
                      </button>
                    ))}
                  </div>
                )}
                <form className="composer" onSubmit={sendMessage}>
                  <textarea
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={handleComposerKeyDown}
                    placeholder="输入消息…"
                    aria-label="聊天消息"
                    rows={2}
                  />
                  <div className="composer-actions">
                    <div>
                      <input
                        ref={fileInputRef}
                        className="visually-hidden"
                        type="file"
                        aria-label="选择聊天附件"
                        onChange={(event) => {
                          const file = event.target.files?.[0]
                          if (file) {
                            setMessages((current) => [
                              ...current,
                              {
                                id: Date.now(),
                                author: 'me',
                                attachment: {
                                  name: file.name,
                                  size: formatFileSize(file.size),
                                },
                                time: new Date().toLocaleTimeString('zh-CN', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  hour12: false,
                                }),
                              },
                            ])
                            showToast('附件已发送到会议聊天')
                          }
                          event.target.value = ''
                        }}
                      />
                      <button
                        type="button"
                        aria-label="添加附件"
                        title="添加附件"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Paperclip size={18} />
                      </button>
                      <button
                        type="button"
                        className={quickRepliesOpen ? 'active' : ''}
                        aria-label="快捷回复"
                        aria-expanded={quickRepliesOpen}
                        title="快捷回复"
                        onClick={() => setQuickRepliesOpen((value) => !value)}
                      >
                        <Smile size={18} />
                      </button>
                    </div>
                    <button
                      type="submit"
                      className="send-button"
                      aria-label="发送消息"
                      title="发送消息"
                      disabled={!draft.trim()}
                    >
                      <ArrowUp size={19} strokeWidth={2.3} />
                    </button>
                  </div>
                </form>
                <p className="composer-hint">Enter 发送 · Shift + Enter 换行</p>
              </div>
            </>
          ) : (
            <div className="meeting-details">
              <div className="detail-invite-card">
                <div className="detail-card-icon">
                  <Link2 size={20} />
                </div>
                <span>会议号</span>
                <strong>pair-721-836</strong>
                <p>复制链接，邀请对方加入这场会议。</p>
                <button type="button" onClick={copyInvite}>
                  <Copy size={16} />
                  复制邀请链接
                </button>
              </div>

              <section className="detail-section">
                <h3>会议信息</h3>
                <div className="detail-row">
                  <span>
                    <Sparkles size={16} />
                    会议主题
                  </span>
                  <strong>产品体验评审</strong>
                </div>
                <div className="detail-row">
                  <span>
                    <CalendarDays size={16} />
                    开始时间
                  </span>
                  <strong>今天 14:30</strong>
                </div>
                <div className="detail-row">
                  <span>
                    <Clock3 size={16} />
                    已进行
                  </span>
                  <strong>{formatDuration(elapsed)}</strong>
                </div>
              </section>

              <section className="detail-section">
                <h3>
                  参会者 <span>2</span>
                </h3>
                <div className="member-row">
                  <Image
                    src="/images/remote-participant.jpg"
                    alt="林知夏"
                    width={40}
                    height={40}
                  />
                  <div>
                    <strong>林知夏</strong>
                    <span>产品设计师</span>
                  </div>
                  <span className="member-status">
                    <AudioLines size={15} />
                  </span>
                </div>
                <div className="member-row">
                  <Image
                    src="/images/local-participant.jpg"
                    alt="陈默"
                    width={40}
                    height={40}
                  />
                  <div>
                    <strong>陈默（我）</strong>
                    <span>会议发起人</span>
                  </div>
                  <span className="member-status muted">
                    {micOn ? <Mic size={15} /> : <MicOff size={15} />}
                  </span>
                </div>
              </section>

              <div className="privacy-card">
                <ShieldCheck size={20} />
                <div>
                  <strong>私密且安全</strong>
                  <p>
                    会议链接仅对你邀请的人生效，聊天内容会在会议结束后清除。
                  </p>
                </div>
              </div>
            </div>
          )}
        </aside>
      </main>

      {showEndConfirm && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={() => setShowEndConfirm(false)}
        >
          <section
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="end-meeting-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close"
              aria-label="关闭"
              onClick={() => setShowEndConfirm(false)}
            >
              <X size={19} />
            </button>
            <div className="confirm-icon">
              <PhoneOff size={24} />
            </div>
            <h2 id="end-meeting-title">确定要结束会议吗？</h2>
            <p>
              会议结束后，本次临时聊天记录将被清除。你可以随时通过原链接重新加入。
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setShowEndConfirm(false)}
              >
                继续会议
              </button>
              <button
                type="button"
                className="danger-button"
                onClick={() => setEnded(true)}
              >
                结束会议
              </button>
            </div>
          </section>
        </div>
      )}

      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
        </div>
      )}
    </div>
  )
}
