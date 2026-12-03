import {
  useEffect, useRef, useState, type ChangeEvent, type FormEvent,
} from 'react';
import './style/JoinForm.css';
import Icon from './Icon';
import LocaleSwitcher from './LocaleSwitcher';
import {
  clearSavedAvatar,
  loadSavedAvatar,
  processAvatarFile,
  saveAvatar,
} from '../avatar';
import { parseRoomFromSearch } from '../roomLink';
import { t } from '../i18n';

const groups = ['brown', 'lightblue', 'pink', 'orange', 'red', 'yellow', 'green', 'blue'];
const apiBase = typeof __SOCKET_URL__ !== 'undefined' ? __SOCKET_URL__.replace(/\/$/, '') : '';

interface JoinFormProps {
  onJoin: (
    name: string,
    roomId: string,
    password: string,
    avatar?: string,
    packName?: string,
    mode?: 'join' | 'create',
  ) => void;
  error: string;
}

export default function JoinForm({ onJoin, error }: JoinFormProps) {
  const urlRoom = parseRoomFromSearch(window.location.search);
  const [mode, setMode] = useState<'join' | 'create'>('join');
  // Prefilled with the last game (or ?room= invite link), so reopening is one click.
  const [name, setName] = useState(localStorage.getItem('playerName') ?? '');
  const [roomId, setRoomId] = useState(() => urlRoom || (localStorage.getItem('roomId') ?? ''));
  const [password, setPassword] = useState(sessionStorage.getItem('teamPassword') ?? '');
  const [showPassword, setShowPassword] = useState(false);
  const [packs, setPacks] = useState<string[]>([]);
  const [packsLoaded, setPacksLoaded] = useState(false);
  const [packName, setPackName] = useState(localStorage.getItem('packName') ?? '');
  const [avatar, setAvatar] = useState(() => loadSavedAvatar());
  const [avatarError, setAvatarError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`${apiBase}/api/packs`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Failed to load packs'))))
      .then((data: { packs?: unknown }) => {
        if (cancelled) return;
        const list = Array.isArray(data.packs)
          ? data.packs.filter((item): item is string => typeof item === 'string')
          : [];
        setPacks(list);
        setPackName((prev) => (prev && list.includes(prev) ? prev : (list[0] ?? '')));
      })
      .catch(() => {
        if (!cancelled) setPacks([]);
      })
      .finally(() => {
        if (!cancelled) setPacksLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarError('');
    try {
      const dataUrl = await processAvatarFile(file);
      setAvatar(dataUrl);
      saveAvatar(dataUrl);
    } catch (err) {
      setAvatar('');
      setAvatarError(t(err instanceof Error ? err.message : 'error.avatarInvalid'));
    }
  };

  const handleAvatarRemove = () => {
    setAvatar('');
    clearSavedAvatar();
    setAvatarError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedRoom = roomId.trim().toUpperCase();
    if (!trimmedName || !password) return;
    if (mode === 'join' && !trimmedRoom) return;
    onJoin(
      trimmedName,
      trimmedRoom,
      password,
      avatar || undefined,
      mode === 'create' ? (packName || undefined) : undefined,
      mode,
    );
  };

  const displayedError = avatarError || error;

  return (
    <section className="join">
      <form className="join__card" onSubmit={handleSubmit}>
        <div className="join__groups" aria-hidden="true">
          {groups.map(group => (
            <span key={group} style={{ backgroundColor: `var(--group-${group})` }}><Icon name={group} /></span>
          ))}
        </div>
        <div className="join__tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'join'}
            className={`join__tab${mode === 'join' ? ' join__tab--active' : ''}`}
            onClick={() => setMode('join')}
          >
            {t('join.tabJoin')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'create'}
            className={`join__tab${mode === 'create' ? ' join__tab--active' : ''}`}
            onClick={() => setMode('create')}
          >
            {t('join.tabCreate')}
          </button>
        </div>
        <div className="join__body">
          <div className="join__head">
            <h1 className="join__title">{t('join.title')}</h1>
            <LocaleSwitcher />
          </div>
          <p className="join__subtitle">{t(mode === 'create' ? 'join.subtitleCreate' : 'join.subtitle')}</p>

          <label className="join__label" htmlFor="join-password">{t('join.password')}</label>
          <div className="join__password-wrap">
            <input
              id="join-password"
              className="field"
              type={showPassword ? 'text' : 'password'}
              value={password}
              autoComplete="off"
              onChange={e => setPassword(e.target.value)}
              autoFocus
            />
            <button
              type="button"
              className="icon-btn join__password-toggle"
              aria-label={t(showPassword ? 'join.hidePassword' : 'join.showPassword')}
              title={t(showPassword ? 'join.hidePassword' : 'join.showPassword')}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              <Icon name={showPassword ? 'eyeOff' : 'eye'} />
            </button>
          </div>

          <label className="join__label" htmlFor="join-name">{t('join.name')}</label>
          <input
            id="join-name"
            className="field"
            type="text"
            value={name}
            maxLength={20}
            placeholder={t('join.namePlaceholder')}
            onChange={e => setName(e.target.value)}
          />

          <label className="join__label" htmlFor="join-room">{t('join.room')}</label>
          <input
            id="join-room"
            className="field"
            type="text"
            value={roomId}
            maxLength={20}
            required={mode === 'join'}
            placeholder={t(mode === 'create' ? 'join.roomPlaceholderCreate' : 'join.roomPlaceholder')}
            onChange={e => setRoomId(e.target.value)}
          />

          {mode === 'create'
            ? (
              <div className="join__settings" aria-label={t('join.roomSettings')}>
                <div className="join__pack-row">
                  <label className="join__label" htmlFor="join-pack">{t('join.pack')}</label>
                  <select
                    id="join-pack"
                    className="field join__pack-select"
                    value={packName}
                    disabled={!packsLoaded || packs.length === 0}
                    onChange={(e) => {
                      setPackName(e.target.value);
                      localStorage.setItem('packName', e.target.value);
                    }}
                  >
                    {!packsLoaded
                      ? <option value="">{t('join.packLoading')}</option>
                      : packs.length === 0
                        ? <option value="">{t('join.packEmpty')}</option>
                        : packs.map((pack) => (
                          <option key={pack} value={pack}>{pack}</option>
                        ))}
                  </select>
                </div>
              </div>
            )
            : null}

          <label className="join__label" htmlFor="join-avatar">{t('join.avatar')}</label>
          <div className="join__avatar">
            <span className="join__avatar-preview" aria-hidden="true">
              {avatar
                ? <img src={avatar} alt="" />
                : (name.trim().slice(0, 1).toUpperCase() || '?')}
            </span>
            <div className="join__avatar-actions">
              <label className="btn join__avatar-btn" htmlFor="join-avatar">
                {t(avatar ? 'join.avatarChange' : 'join.avatarChoose')}
              </label>
              <input
                ref={fileInputRef}
                id="join-avatar"
                className="join__avatar-input"
                type="file"
                accept="image/*"
                onChange={(e) => { void handleAvatarChange(e); }}
              />
              {avatar
                ? (
                  <button type="button" className="btn" onClick={handleAvatarRemove}>
                    {t('join.avatarRemove')}
                  </button>
                )
                : null}
            </div>
          </div>

          {displayedError ? <p className="join__error" role="alert">{displayedError}</p> : null}

          <button
            className="btn btn--primary btn--big"
            type="submit"
            disabled={!name.trim() || !password || (mode === 'join' && !roomId.trim())}
          >
            {t(mode === 'create' ? 'join.createBtn' : 'join.submit')}
          </button>
        </div>
      </form>
    </section>
  );
}
