"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { fetchUserMe, fetchUserPhotoAsBlob } from "@/lib/api";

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
    if (profile.photo_url.includes("googleusercontent.com")) {
      photoUrl = profile.photo_url;
    } else {
      photoUrl = await fetchUserPhotoAsBlob();
    }
  }
  return { photoUrl, initial, displayName };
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
      resetShared();
      sharedKey = cacheKey;
      const generation = loadGeneration;
      setPortrait({
        photoUrl: null,
        initial: sessionName.slice(0, 1).toUpperCase(),
        displayName: sessionName,
      });
      sharedPromise = loadPortrait(sessionName)
        .then((value) => {
          if (generation !== loadGeneration || sharedKey !== cacheKey) return value;
          notify(value);
          return value;
        })
        .catch(() => {
          const fallback: CurrentUserPortrait = {
            photoUrl: null,
            initial: sessionName.slice(0, 1).toUpperCase(),
            displayName: sessionName,
          };
          if (generation === loadGeneration && sharedKey === cacheKey) {
            notify(fallback);
          }
          return fallback;
        })
        .finally(() => {
          if (generation === loadGeneration) sharedPromise = null;
        });
      void sharedPromise.then(onUpdate);
    }

    return () => {
      active = false;
      listeners.delete(onUpdate);
    };
  }, [session, sessionName, cacheKey, status]);

  return portrait;
}
