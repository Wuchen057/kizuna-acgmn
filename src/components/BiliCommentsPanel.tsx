import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  ThumbsUp,
  X,
} from 'lucide-react';
import type { BiliCommentItem } from '../../shared/types';

interface BiliCommentsPanelProps {
  bvid?: string | null;
  trackTitle: string;
  onToast?: (msg: string) => void;
}

interface SubReplyState {
  expanded: boolean;
  loading: boolean;
  items: BiliCommentItem[];
  page: number;
  hasMore: boolean;
  totalCount: number;
  error?: string;
}

interface ReplyTarget {
  rootRpid: string;
  parentRpid: string;
  uname: string;
}

function formatCommentTime(unixSec: number): string {
  if (!unixSec) return '';
  const nowSec = Math.floor(Date.now() / 1000);
  const diff = Math.max(0, nowSec - unixSec);
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  const d = new Date(unixSec * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return y === new Date().getFullYear() ? `${m}-${day} ${hh}:${mm}` : `${y}-${m}-${day}`;
}

function formatCount(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`;
  return String(n);
}

export const BiliCommentsPanel: React.FC<BiliCommentsPanelProps> = ({ bvid, trackTitle, onToast }) => {
  const [sort, setSort] = useState<'hot' | 'time'>('hot');
  const [items, setItems] = useState<BiliCommentItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [canPost, setCanPost] = useState(false);
  const [loginHint, setLoginHint] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [subStates, setSubStates] = useState<Record<string, SubReplyState>>({});
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [likingMap, setLikingMap] = useState<Record<string, boolean>>({});

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const reqIdRef = useRef(0);

  const fetchComments = useCallback(
    async (targetPage: number, targetSort: 'hot' | 'time', append: boolean) => {
      if (!bvid) return;
      const myReq = ++reqIdRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const res = await window.kizuna.getBiliVideoComments(bvid, targetSort, targetPage);
        if (reqIdRef.current !== myReq) return;
        setTotalCount(res.totalCount);
        setPage(res.page);
        setHasMore(res.hasMore);
        setCanPost(res.canPost);
        setLoginHint(res.loginHint);
        if (append) {
          setItems((prev) => {
            const existing = new Set(prev.map((x) => x.rpid));
            const fresh = res.items.filter((x) => !existing.has(x.rpid));
            return [...prev, ...fresh];
          });
        } else {
          setItems(res.items);
          setSubStates({});
        }
      } catch (err) {
        if (reqIdRef.current !== myReq) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (reqIdRef.current === myReq) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [bvid],
  );

  // Reset & load when bvid or sort changes
  useEffect(() => {
    setItems([]);
    setTotalCount(0);
    setPage(1);
    setHasMore(false);
    setSubStates({});
    setReplyTarget(null);
    setError(null);
    if (bvid) {
      fetchComments(1, sort, false);
    }
  }, [bvid, sort, fetchComments]);

  const handleLoadSubReplies = async (rootRpid: string, nextPage = 1, append = false) => {
    if (!bvid) return;
    setSubStates((prev) => ({
      ...prev,
      [rootRpid]: {
        expanded: true,
        loading: true,
        items: append ? prev[rootRpid]?.items ?? [] : [],
        page: nextPage,
        hasMore: prev[rootRpid]?.hasMore ?? false,
        totalCount: prev[rootRpid]?.totalCount ?? 0,
      },
    }));
    try {
      const res = await window.kizuna.getBiliSubComments(bvid, rootRpid, nextPage);
      setSubStates((prev) => {
        const prevItems = append ? prev[rootRpid]?.items ?? [] : [];
        const existing = new Set(prevItems.map((x) => x.rpid));
        const merged = [...prevItems, ...res.items.filter((x) => !existing.has(x.rpid))];
        return {
          ...prev,
          [rootRpid]: {
            expanded: true,
            loading: false,
            items: merged,
            page: res.page,
            hasMore: res.hasMore,
            totalCount: res.totalCount,
          },
        };
      });
    } catch (err) {
      setSubStates((prev) => ({
        ...prev,
        [rootRpid]: {
          expanded: true,
          loading: false,
          items: prev[rootRpid]?.items ?? [],
          page: prev[rootRpid]?.page ?? 1,
          hasMore: false,
          totalCount: prev[rootRpid]?.totalCount ?? 0,
          error: err instanceof Error ? err.message : String(err),
        },
      }));
    }
  };

  const handleToggleLike = async (target: BiliCommentItem, rootRpidForSub?: string) => {
    if (!bvid || likingMap[target.rpid]) return;
    if (!canPost) {
      onToast?.(loginHint || '请先在设置中扫码登录 B站账号');
      return;
    }
    const nextLiked = !target.liked;
    const delta = nextLiked ? 1 : -1;

    const applyUpdate = (likedVal: boolean, likeDelta: number) => {
      if (!rootRpidForSub) {
        setItems((prev) =>
          prev.map((c) =>
            c.rpid === target.rpid
              ? { ...c, liked: likedVal, likeCount: Math.max(0, c.likeCount + likeDelta) }
              : c,
          ),
        );
      } else {
        // Update both expanded sub-replies and inline preview replies
        setSubStates((prev) => {
          const cur = prev[rootRpidForSub];
          if (!cur) return prev;
          return {
            ...prev,
            [rootRpidForSub]: {
              ...cur,
              items: cur.items.map((s) =>
                s.rpid === target.rpid
                  ? { ...s, liked: likedVal, likeCount: Math.max(0, s.likeCount + likeDelta) }
                  : s,
              ),
            },
          };
        });
        setItems((prev) =>
          prev.map((c) =>
            c.rpid === rootRpidForSub
              ? {
                  ...c,
                  previewReplies: c.previewReplies.map((s) =>
                    s.rpid === target.rpid
                      ? { ...s, liked: likedVal, likeCount: Math.max(0, s.likeCount + likeDelta) }
                      : s,
                  ),
                }
              : c,
          ),
        );
      }
    };

    setLikingMap((m) => ({ ...m, [target.rpid]: true }));
    applyUpdate(nextLiked, delta);

    try {
      await window.kizuna.toggleBiliCommentLike(bvid, target.rpid, nextLiked);
    } catch (err) {
      applyUpdate(!nextLiked, -delta);
      onToast?.(err instanceof Error ? err.message : '点赞失败');
    } finally {
      setLikingMap((m) => {
        const next = { ...m };
        delete next[target.rpid];
        return next;
      });
    }
  };

  const startReply = (rootRpid: string, parentRpid: string, uname: string) => {
    setReplyTarget({ rootRpid, parentRpid, uname });
    setTimeout(() => textareaRef.current?.focus(), 20);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!bvid || submitting) return;
    const rawText = draft.trim();
    if (!rawText) return;
    if (!canPost) {
      onToast?.(loginHint || '请先在设置中扫码登录 B站账号');
      return;
    }

    // For replying to a sub-comment (parent !== root), prepend Bilibili's standard "回复 @xxx :"
    const finalMessage =
      replyTarget && replyTarget.parentRpid !== replyTarget.rootRpid && !rawText.startsWith(`回复 @${replyTarget.uname}`)
        ? `回复 @${replyTarget.uname} :${rawText}`
        : rawText;

    setSubmitting(true);
    try {
      const res = await window.kizuna.postBiliComment({
        bvid,
        message: finalMessage,
        rootRpid: replyTarget?.rootRpid,
        parentRpid: replyTarget?.parentRpid,
      });

      if (replyTarget) {
        const rootId = replyTarget.rootRpid;
        setItems((prev) =>
          prev.map((c) =>
            c.rpid === rootId
              ? {
                  ...c,
                  subReplyCount: c.subReplyCount + 1,
                  previewReplies: [...c.previewReplies, res.item].slice(-3),
                }
              : c,
          ),
        );
        setSubStates((prev) => {
          const cur = prev[rootId];
          if (!cur) return prev;
          return {
            ...prev,
            [rootId]: {
              ...cur,
              expanded: true,
              items: [...cur.items, res.item],
              totalCount: cur.totalCount + 1,
            },
          };
        });
      } else {
        setItems((prev) => {
          const pinned = prev.filter((c) => c.isPinned);
          const rest = prev.filter((c) => !c.isPinned);
          return [...pinned, res.item, ...rest];
        });
      }

      setTotalCount((n) => n + 1);
      setDraft('');
      setReplyTarget(null);
      onToast?.(res.message || '评论发送成功');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : '发送评论失败');
    } finally {
      setSubmitting(false);
    }
  };

  if (!bvid) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center text-slate-400 px-6 space-y-2.5">
        <MessageSquare className="w-9 h-9 opacity-35" />
        <div className="text-sm font-medium text-slate-300">当前歌曲暂无关联的 B站视频评论区</div>
        <p className="text-xs text-slate-500 max-w-sm leading-relaxed">
          通过 B站在线搜歌或从 B站歌单播放的歌曲会自动匹配原视频（BV号）评论区，支持查看热评、展开楼中楼、点赞与直接回复。
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5">
      {/* Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-white/[0.06] border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setSort('hot')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition ${
                sort === 'hot' ? 'bg-accent text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              最热
            </button>
            <button
              type="button"
              onClick={() => setSort('time')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition ${
                sort === 'time' ? 'bg-accent text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              最新
            </button>
          </div>
          <span className="text-[11px] text-slate-400 tabular-nums">
            共 <b className="text-slate-200">{totalCount.toLocaleString()}</b> 条评论
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => fetchComments(1, sort, false)}
            disabled={loading}
            className="px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-white/15 text-[11px] text-slate-200 flex items-center gap-1 cursor-pointer transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
          <button
            type="button"
            onClick={() => window.kizuna.openExternalUrl(`https://www.bilibili.com/video/${bvid}`)}
            className="px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-white/15 text-[11px] text-sky-300 flex items-center gap-1 cursor-pointer transition"
            title={`在浏览器中打开原视频 ${bvid}`}
          >
            <ExternalLink className="w-3 h-3" />
            原视频
          </button>
        </div>
      </div>

      {/* Login / bili_jct hint banner when viewing is allowed but posting needs re-login */}
      {!canPost && loginHint && (
        <div className="px-3 py-2 rounded-xl bg-amber-500/12 border border-amber-400/30 text-[11px] text-amber-200/95 flex items-start gap-2 leading-relaxed">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-300" />
          <span>{loginHint}</span>
        </div>
      )}

      {/* Comment / Reply Composer */}
      <form onSubmit={handleSubmit} className="rounded-xl bg-white/[0.045] border border-white/[0.1] p-2.5 space-y-2">
        {replyTarget && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-accent/18 border border-accent/35 text-[11px] text-white">
            <span className="truncate">
              正在回复 <b className="text-sky-200">@{replyTarget.uname}</b>
            </span>
            <button
              type="button"
              onClick={() => setReplyTarget(null)}
              className="text-slate-300 hover:text-white cursor-pointer"
              title="取消回复，改为发表主评论"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            rows={2}
            value={draft}
            disabled={!canPost || submitting}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={
              canPost
                ? replyTarget
                  ? `回复 @${replyTarget.uname}...（Ctrl + Enter 快速发送）`
                  : `发一条友善的评论聊聊《${trackTitle}》吧...（Ctrl + Enter 发送）`
                : '登录 B站账号后即可在此直接发表评论与回复...'
            }
            className="flex-1 resize-none rounded-lg bg-black/40 border border-white/10 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-accent disabled:opacity-55"
          />
          <button
            type="submit"
            disabled={!canPost || submitting || !draft.trim()}
            className="h-[52px] px-3.5 rounded-lg bg-accent hover:brightness-110 disabled:opacity-45 disabled:hover:brightness-100 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition shrink-0"
          >
            {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            {replyTarget ? '回复' : '发送'}
          </button>
        </div>
      </form>

      {/* Comments Scroll List */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-2 space-y-3">
        {loading && items.length === 0 ? (
          <div className="h-40 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-accent" />
            正在拉取 B站视频 ({bvid}) 评论区...
          </div>
        ) : error && items.length === 0 ? (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-200 flex items-center justify-between gap-3">
            <span>评论拉取失败：{error}</span>
            <button
              type="button"
              onClick={() => fetchComments(1, sort, false)}
              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-100 cursor-pointer shrink-0"
            >
              重试
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="h-40 flex flex-col items-center justify-center text-xs text-slate-500 space-y-1.5">
            <MessageSquare className="w-7 h-7 opacity-35" />
            <span>该视频暂时还没有评论，来抢个沙发吧~</span>
          </div>
        ) : (
          <>
            {items.map((c) => {
              const subState = subStates[c.rpid];
              const subExpanded = Boolean(subState?.expanded);
              const displayedSubs = subExpanded ? subState.items : c.previewReplies;

              return (
                <div
                  key={c.rpid}
                  className="p-3 rounded-xl bg-white/[0.035] border border-white/[0.07] hover:border-white/[0.12] transition space-y-2"
                >
                  <div className="flex items-start gap-2.5">
                    {c.avatar ? (
                      <img
                        src={c.avatar}
                        alt={c.uname}
                        className="w-8 h-8 rounded-full object-cover border border-white/10 shrink-0 bg-slate-800"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-slate-700 text-slate-200 text-xs font-bold flex items-center justify-center shrink-0">
                        {c.uname.slice(0, 1)}
                      </div>
                    )}

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className={`font-semibold truncate max-w-[200px] ${c.isVip ? 'text-pink-300' : 'text-slate-200'}`}>
                          {c.uname}
                        </span>
                        {c.level > 0 && (
                          <span className="px-1.5 py-0.2 rounded bg-white/10 text-[10px] font-mono text-slate-300">
                            LV{c.level}
                          </span>
                        )}
                        {c.isPinned && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-400/35 text-[10px] font-semibold text-rose-200">
                            UP置顶
                          </span>
                        )}
                      </div>

                      <p className="text-[13px] text-slate-100 leading-relaxed whitespace-pre-wrap break-words">
                        {c.message}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-slate-400">
                        <span>{formatCommentTime(c.ctime)}</span>
                        {c.location && <span className="text-slate-500">IP属地：{c.location}</span>}
                        <button
                          type="button"
                          onClick={() => handleToggleLike(c)}
                          disabled={Boolean(likingMap[c.rpid])}
                          className={`inline-flex items-center gap-1 cursor-pointer transition ${
                            c.liked ? 'text-accent font-semibold' : 'hover:text-slate-200'
                          }`}
                        >
                          <ThumbsUp className={`w-3 h-3 ${c.liked ? 'fill-current' : ''}`} />
                          <span className="tabular-nums">{c.likeCount > 0 ? formatCount(c.likeCount) : '赞'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => startReply(c.rpid, c.rpid, c.uname)}
                          className="hover:text-white cursor-pointer transition"
                        >
                          回复
                        </button>
                      </div>

                      {/* Sub-Replies (楼中楼) */}
                      {(displayedSubs.length > 0 || c.subReplyCount > 0) && (
                        <div className="mt-2 pl-3 border-l-2 border-white/10 space-y-2 pt-0.5">
                          {displayedSubs.map((sub) => (
                            <div key={sub.rpid} className="space-y-0.5 text-xs">
                              <div className="flex items-start gap-2">
                                {sub.avatar ? (
                                  <img
                                    src={sub.avatar}
                                    alt={sub.uname}
                                    className="w-5 h-5 rounded-full object-cover shrink-0 mt-0.5 bg-slate-800"
                                  />
                                ) : (
                                  <div className="w-5 h-5 rounded-full bg-slate-700 text-[10px] text-slate-200 flex items-center justify-center shrink-0 mt-0.5">
                                    {sub.uname.slice(0, 1)}
                                  </div>
                                )}
                                <div className="flex-1 min-w-0">
                                  <span className={`font-medium mr-1.5 ${sub.isVip ? 'text-pink-300' : 'text-slate-300'}`}>
                                    {sub.uname}
                                  </span>
                                  <span className="text-slate-200 whitespace-pre-wrap break-words">{sub.message}</span>
                                  <div className="flex items-center gap-3 mt-0.5 text-[10px] text-slate-500">
                                    <span>{formatCommentTime(sub.ctime)}</span>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleLike(sub, c.rpid)}
                                      disabled={Boolean(likingMap[sub.rpid])}
                                      className={`inline-flex items-center gap-1 cursor-pointer transition ${
                                        sub.liked ? 'text-accent font-semibold' : 'hover:text-slate-300'
                                      }`}
                                    >
                                      <ThumbsUp className={`w-2.5 h-2.5 ${sub.liked ? 'fill-current' : ''}`} />
                                      <span className="tabular-nums">{sub.likeCount > 0 ? formatCount(sub.likeCount) : '赞'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => startReply(c.rpid, sub.rpid, sub.uname)}
                                      className="hover:text-slate-200 cursor-pointer transition"
                                    >
                                      回复
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          ))}

                          {subState?.loading && (
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-400 py-1">
                              <Loader2 className="w-3 h-3 animate-spin text-accent" />
                              加载回复中...
                            </div>
                          )}

                          {subState?.error && (
                            <div className="text-[11px] text-rose-300">{subState.error}</div>
                          )}

                          <div className="flex items-center gap-3 text-[11px]">
                            {!subExpanded && c.subReplyCount > displayedSubs.length && (
                              <button
                                type="button"
                                onClick={() => handleLoadSubReplies(c.rpid, 1, false)}
                                className="text-sky-300 hover:text-sky-200 flex items-center gap-0.5 cursor-pointer"
                              >
                                <ChevronDown className="w-3 h-3" />
                                展开全部 {c.subReplyCount} 条回复
                              </button>
                            )}
                            {subExpanded && subState?.hasMore && !subState.loading && (
                              <button
                                type="button"
                                onClick={() => handleLoadSubReplies(c.rpid, subState.page + 1, true)}
                                className="text-sky-300 hover:text-sky-200 flex items-center gap-0.5 cursor-pointer"
                              >
                                <ChevronDown className="w-3 h-3" />
                                加载更多回复 ({subState.items.length}/{subState.totalCount})
                              </button>
                            )}
                            {subExpanded && (
                              <button
                                type="button"
                                onClick={() =>
                                  setSubStates((prev) => ({
                                    ...prev,
                                    [c.rpid]: { ...prev[c.rpid], expanded: false },
                                  }))
                                }
                                className="text-slate-400 hover:text-slate-200 flex items-center gap-0.5 cursor-pointer"
                              >
                                <ChevronUp className="w-3 h-3" />
                                收起回复
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {hasMore && (
              <div className="pt-1 pb-3 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => fetchComments(page + 1, sort, true)}
                  className="px-4 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer transition disabled:opacity-50"
                >
                  {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {loadingMore ? '加载中...' : '加载更多评论'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
