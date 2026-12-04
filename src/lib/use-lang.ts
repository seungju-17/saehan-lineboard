'use client';
import { useCallback, useSyncExternalStore } from 'react';
import { isLang, tr, type Lang } from './i18n';

/** 근무자 화면 언어. 휴대폰(브라우저)에 기억하고, 처음이면 휴대폰 언어를 따른다. 바꾸면 열린 화면이 모두 함께 바뀐다. */
const KEY = 'lb_lang';
const EVENT = 'lb-lang';

function read(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (isLang(v)) return v;
  } catch { /* 저장소를 못 쓰는 브라우저 */ }
  const nav = typeof navigator !== 'undefined' ? navigator.language.slice(0, 2) : 'ko';
  return isLang(nav) ? nav : 'ko';
}
function subscribe(cb: () => void): () => void {
  window.addEventListener(EVENT, cb); window.addEventListener('storage', cb);
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', cb); };
}

export function setLang(l: Lang): void {
  try { localStorage.setItem(KEY, l); } catch { /* 저장 못 해도 이번 화면은 바꾼다 */ }
  document.documentElement.lang = l;
  window.dispatchEvent(new Event(EVENT));
}

export function useLang(): { lang: Lang; t: (key: string, v?: Record<string, string | number>) => string } {
  const lang = useSyncExternalStore(subscribe, read, () => 'ko' as Lang);
  const t = useCallback((key: string, v?: Record<string, string | number>) => tr(lang, key, v), [lang]);
  return { lang, t };
}
