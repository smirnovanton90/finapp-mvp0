"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { fetchUserMe, fetchUserPhotoAsBlob, isUserPhotoEndpoint } from "@/lib/api";

export type CurrentUserPortrait = {
  photoUrl: string | null;
  initial: string;
  displayName: string;
};

const EMPTY: CurrentUserPortrait = {
  photoUrl: null,
  initial: "",
  displayName: "",
};

/** Один запрос профиля/фото на текущего пользователя — шапка и бейджи «добавлено вами» делят кэш. */
let shared: CurrentUserPortrait | null = null;
let sharedPromise: Promise<CurrentUserPortrait> | null = null;
let sharedKey = "";
let sharedFallbackName = "";
let loadGeneration = 0;
const listeners = new Set<(value: CurrentUserPortrait) => void>();

function notify(value: CurrentUserPortrait) {
  shared = value;
  listeners.forEach((listener) => listener(value));
}

function resetShared() {
  loadGeneration += 1;
  shared = null;
  sharedPromise = null;
  sharedKey = "";
  sharedFallbackName = "";
}

function sessionCacheKey(
  session: { user?: { id?: string | null; name?: string | null } | null } | null | undefined
): string {
  const id = session?.user?.id?.trim();
  if (id) return `id:${id}`;
  const name = session?.user?.name?.trim();
  return name ? `name:${name}` : "";
}

function firstNameFromSession(
  session: { user?: { name?: string | null } | null } | null | undefined
): string {
  return session?.user?.name?.trim().split(/\s+/)[0] || "";
}

async function loadPortrait(sessionFallbackName: string): Promise<CurrentUserPortrait> {
  const profile = await fetchUserMe();
  const displayName =
    profile.first_name?.trim() ||
    profile.name?.trim().split(/\s+/)[0] ||
    sessionFallbackName ||
    "";
  const initial = displayName.slice(0, 1).toUpperCase();
  let photoUrl: string | null = null;
  if (profile.photo_url) {
    photoUrl = isUserPhotoEndpoint(profile.photo_url)
      ? await fetchUserPhotoAsBlob()
      : profile.photo_url;
  }
  return { photoUrl, initial, displayName };
}

function beginPortraitLoad(
  cacheKey: string,
  sessionFallbackName: string
): Promise<CurrentUserPortrait> {
  resetShared();
  sharedKey = cacheKey;
  sharedFallbackName = sessionFallbackName;
  const generation = loadGeneration;
  sharedPromise = loadPortrait(sessionFallbackName)
    .then((value) => {
      if (generation !== loadGeneration || sharedKey !== cacheKey) return value;
      notify(value);
      return value;
    })
    .catch(() => {
      const fallback: CurrentUserPortrait = {
        photoUrl: null,
        initial: sessionFallbackName.slice(0, 1).toUpperCase(),
        displayName: sessionFallbackName,
      };
      if (generation === loadGeneration && sharedKey === cacheKey) {
        notify(fallback);
      }
      return fallback;
    })
    .finally(() => {
      if (generation === loadGeneration) sharedPromise = null;
    });
  return sharedPromise;
}

/** Повторно загружает общий портрет после изменения фотографии в профиле. */
export function refreshCurrentUserPortrait(): Promise<CurrentUserPortrait> | null {
  if (!sharedKey) return null;
  return beginPortraitLoad(sharedKey, sharedFallbackName);
}

export function useCurrentUserPortrait(): CurrentUserPortrait {
  const { data: session, status } = useSession();
  const sessionName = firstNameFromSession(session);
  const cacheKey = sessionCacheKey(
    session as { user?: { id?: string | null; name?: string | null } | null } | null
  );
  const [portrait, setPortrait] = useState<CurrentUserPortrait>(
    () =>
      shared && sharedKey === cacheKey
        ? shared
        : {
            photoUrl: null,
            initial: sessionName.slice(0, 1).toUpperCase(),
            displayName: sessionName,
          }
  );

  useEffect(() => {
    if (status === "loading") return;
    if (status === "unauthenticated" || !session || !cacheKey) {
      resetShared();
      // Session state is the external source for this shared portrait cache.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPortrait(EMPTY);
      return;
    }

    let active = true;
    const onUpdate = (value: CurrentUserPortrait) => {
      if (active) setPortrait(value);
    };
    listeners.add(onUpdate);

    if (shared && sharedKey === cacheKey) {
      setPortrait(shared);
    } else if (sharedPromise && sharedKey === cacheKey) {
      setPortrait({
        photoUrl: null,
        initial: sessionName.slice(0, 1).toUpperCase(),
        displayName: sessionName,
      });
      void sharedPromise.then(onUpdate);
    } else {
      setPortrait({
        photoUrl: null,
        initial: sessionName.slice(0, 1).toUpperCase(),
        displayName: sessionName,
      });
      sharedPromise = beginPortraitLoad(cacheKey, sessionName);
      void sharedPromise.then(onUpdate);
    }

    return () => {
      active = false;
      listeners.delete(onUpdate);
    };
  }, [session, sessionName, cacheKey, status]);

  return portrait;
}
