import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  FIELD_LIMITS,
  handleFirestoreError,
  OperationType,
  signInWithGooglePopup,
  signOutUser,
} from '../firebase';
import {
  DEFAULT_LIBRARY,
  DEFAULT_SEGMENTS,
  DEFAULT_SERVICE,
} from '../data/defaultCatalog';
import type {
  LibraryItem,
  ServicePlan,
  ServiceSegment,
  SlideItem,
  ThemeMode,
  UserProfile,
} from '../types';

function clampSlides(slides: SlideItem[], maxCount: number): SlideItem[] {
  return slides.slice(0, maxCount).map((s, idx) => ({
    id: (s.id || `slide-${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `slide-${idx + 1}`,
    label: (s.label || `Slide ${idx + 1}`).slice(0, FIELD_LIMITS.slideLabelMax),
    heading: (s.heading || '').slice(0, FIELD_LIMITS.slideHeadingMax),
    body: (s.body || '').slice(0, FIELD_LIMITS.slideBodyMax),
    footer: (s.footer || '').slice(0, FIELD_LIMITS.slideFooterMax),
  }));
}

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function useFirestoreWorkspace() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [services, setServices] = useState<ServicePlan[]>([DEFAULT_SERVICE]);
  const [activeServiceId, setActiveServiceId] = useState<string>(DEFAULT_SERVICE.id);
  const [segments, setSegments] = useState<ServiceSegment[]>(DEFAULT_SEGMENTS);
  const [library, setLibrary] = useState<LibraryItem[]>(DEFAULT_LIBRARY);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [fatalFirestoreError, setFatalFirestoreError] = useState<Error | null>(null);

  if (fatalFirestoreError) {
    throw fatalFirestoreError;
  }

  const reportFirestoreError = useCallback(
    (error: unknown, operationType: OperationType, path: string | null) => {
      try {
        handleFirestoreError(error, operationType, path);
      } catch (wrapped) {
        setFatalFirestoreError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
    [],
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      setFatalFirestoreError(null);
      if (!nextUser) {
        setProfile(null);
        setServices([DEFAULT_SERVICE]);
        setActiveServiceId(DEFAULT_SERVICE.id);
        setSegments(DEFAULT_SEGMENTS);
        setLibrary(DEFAULT_LIBRARY);
      }
    });
    return unsub;
  }, []);

  // Upsert user profile on sign-in
  useEffect(() => {
    if (!authReady || !user) return;
    let active = true;
    const userRef = doc(db, 'users', user.uid);
    const ensureProfile = async () => {
      try {
        const snap = await getDoc(userRef);
        if (!active) return;
        if (snap.exists()) {
          const data = snap.data() as UserProfile;
          setProfile(data);
        } else {
          const initialProfile = {
            uid: user.uid,
            displayName: (user.displayName || 'Media Operator').slice(0, 120),
            email: (user.email || 'operator@selahcue.app').slice(0, 200),
            preferredTheme: 'dark' as ThemeMode,
            defaultTargetLang: 'es',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(userRef, initialProfile);
          if (active) {
            setProfile({
              uid: user.uid,
              displayName: initialProfile.displayName,
              email: initialProfile.email,
              preferredTheme: 'dark',
              defaultTargetLang: 'es',
            });
          }
        }
      } catch (err) {
        if (active) {
          reportFirestoreError(err, OperationType.GET, `users/${user.uid}`);
        }
      }
    };
    void ensureProfile();
    return () => {
      active = false;
    };
  }, [authReady, user, reportFirestoreError]);

  // Subscribe to user's services & library when signed in
  useEffect(() => {
    if (!authReady || !user) return;
    setCloudLoading(true);
    const uid = user.uid;

    const servicesQuery = query(
      collection(db, 'services'),
      where('ownerId', '==', uid),
      limit(25),
    );
    const unsubServices = onSnapshot(
      servicesQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ServicePlan, 'id'>),
        }));
        setServices(list);
        setActiveServiceId((prev) => {
          if (list.some((s) => s.id === prev)) return prev;
          return list[0]?.id ?? '';
        });
        setCloudLoading(false);
      },
      (err) => {
        setCloudLoading(false);
        reportFirestoreError(err, OperationType.LIST, 'services');
      },
    );

    const libraryQuery = query(
      collection(db, 'library'),
      where('ownerId', '==', uid),
      limit(40),
    );
    const unsubLibrary = onSnapshot(
      libraryQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<LibraryItem, 'id'>),
        }));
        setLibrary(list);
      },
      (err) => {
        reportFirestoreError(err, OperationType.LIST, 'library');
      },
    );

    return () => {
      unsubServices();
      unsubLibrary();
    };
  }, [authReady, user, reportFirestoreError]);

  // Subscribe to segments of active cloud service
  useEffect(() => {
    if (!authReady || !user || !activeServiceId) {
      if (user && !activeServiceId) {
        setSegments([]);
      }
      return;
    }

    const segPath = `services/${activeServiceId}/segments`;
    const segQuery = query(
      collection(db, segPath),
      orderBy('orderIndex', 'asc'),
      limit(50),
    );
    const unsub = onSnapshot(
      segQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ServiceSegment, 'id'>),
        }));
        setSegments(list);
      },
      (err) => {
        reportFirestoreError(err, OperationType.LIST, segPath);
      },
    );

    return unsub;
  }, [authReady, user, activeServiceId, reportFirestoreError]);

  const handleSignIn = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(null);
        return;
      }
      if (code === 'auth/popup-blocked') {
        setAuthError('Sign-in popup was blocked. Allow popups or open in a new tab.');
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        setAuthError('Google Sign-In is unavailable on this preview domain.');
        return;
      }
      if (code === 'auth/network-request-failed') {
        setAuthError('Network error while signing in. Please check your connection.');
        return;
      }
      setAuthError('Sign-in could not be completed. Please try again.');
    }
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthError(null);
    await signOutUser();
  }, []);

  const updatePreferences = useCallback(
    async (updates: Partial<Pick<UserProfile, 'preferredTheme' | 'defaultTargetLang'>>) => {
      if (!user) return;
      const userRef = doc(db, 'users', user.uid);
      try {
        await updateDoc(userRef, {
          ...updates,
          updatedAt: serverTimestamp(),
        });
        setProfile((prev) => (prev ? { ...prev, ...updates } : prev));
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [user, reportFirestoreError],
  );

  // Explicit user-triggered seed (<= 10 docs total: 1 service + 5 segments + 3 library items = 9 docs)
  const seedStarterService = useCallback(async () => {
    if (!user || seeding) return;
    setSeeding(true);
    try {
      const serviceId = makeSafeId('svc');
      const svcRef = doc(db, 'services', serviceId);
      // Commit parent service document first so subcollection rules' parentServiceOwned() check succeeds.
      await setDoc(svcRef, {
        ownerId: user.uid,
        title: DEFAULT_SERVICE.title.slice(0, FIELD_LIMITS.titleMax) || 'Sunday Morning Gathering',
        dateLabel: DEFAULT_SERVICE.dateLabel.slice(0, 64) || 'Sunday · 10:00 AM',
        targetEndTime: DEFAULT_SERVICE.targetEndTime.slice(0, 32) || '11:30 AM',
        status: 'live',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const batch = writeBatch(db);
      DEFAULT_SEGMENTS.slice(0, 5).forEach((seg, index) => {
        const segId = makeSafeId('seg');
        const segRef = doc(db, `services/${serviceId}/segments`, segId);
        batch.set(segRef, {
          serviceId,
          ownerId: user.uid,
          orderIndex: index,
          type: seg.type,
          title: seg.title.trim().slice(0, FIELD_LIMITS.segmentTitleMax) || 'Untitled Segment',
          speaker: seg.speaker.slice(0, FIELD_LIMITS.speakerMax),
          plannedDurationSec: Math.max(60, Math.min(18000, Math.round(seg.plannedDurationSec))),
          actualDurationSec: 0,
          stageNotes: seg.stageNotes.slice(0, FIELD_LIMITS.stageNotesMax),
          slides: clampSlides(seg.slides, FIELD_LIMITS.maxSegmentSlides),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      DEFAULT_LIBRARY.slice(0, 3).forEach((item) => {
        const libId = makeSafeId('lib');
        const libRef = doc(db, 'library', libId);
        batch.set(libRef, {
          ownerId: user.uid,
          category: item.category,
          title: item.title.trim().slice(0, FIELD_LIMITS.segmentTitleMax) || 'Untitled Item',
          subtitle: item.subtitle.slice(0, FIELD_LIMITS.segmentTitleMax),
          slides: clampSlides(item.slides, FIELD_LIMITS.maxLibrarySlides),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      await batch.commit();
      setActiveServiceId(serviceId);
    } catch (err) {
      reportFirestoreError(err, OperationType.WRITE, 'services');
    } finally {
      setSeeding(false);
    }
  }, [user, seeding, reportFirestoreError]);

  const createService = useCallback(
    async (title: string, dateLabel: string, targetEndTime: string) => {
      const cleanTitle = title.trim().slice(0, FIELD_LIMITS.titleMax) || 'New Service Plan';
      const cleanDateLabel = dateLabel.trim().slice(0, 64) || 'Upcoming Sunday';
      const cleanEndTime = targetEndTime.trim().slice(0, 32) || '11:30 AM';
      if (!user) {
        const localId = makeSafeId('svc');
        const created: ServicePlan = {
          id: localId,
          ownerId: 'local-preview',
          title: cleanTitle,
          dateLabel: cleanDateLabel,
          targetEndTime: cleanEndTime,
          status: 'draft',
        };
        setServices((prev) => [created, ...prev]);
        setActiveServiceId(localId);
        setSegments([]);
        return localId;
      }

      const serviceId = makeSafeId('svc');
      try {
        await setDoc(doc(db, 'services', serviceId), {
          ownerId: user.uid,
          title: cleanTitle,
          dateLabel: cleanDateLabel,
          targetEndTime: cleanEndTime,
          status: 'draft',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setActiveServiceId(serviceId);
        return serviceId;
      } catch (err) {
        reportFirestoreError(err, OperationType.CREATE, `services/${serviceId}`);
        return null;
      }
    },
    [user, reportFirestoreError],
  );

  const addSegmentToService = useCallback(
    async (
      input: Omit<ServiceSegment, 'id' | 'serviceId' | 'ownerId' | 'orderIndex' | 'actualDurationSec'>,
    ) => {
      const segId = makeSafeId('seg');
      const nextIndex = Math.min(200, Math.max(0, segments.length));
      const cleanTitle =
        input.title.trim().slice(0, FIELD_LIMITS.segmentTitleMax) || 'Untitled Segment';
      const cleanSpeaker = (input.speaker || '').slice(0, FIELD_LIMITS.speakerMax);
      const cleanPlannedDuration = Math.max(
        60,
        Math.min(18000, Math.round(input.plannedDurationSec || 60)),
      );
      const cleanNotes = (input.stageNotes || '').slice(0, FIELD_LIMITS.stageNotesMax);
      const sanitizedSlides = clampSlides(input.slides, FIELD_LIMITS.maxSegmentSlides);
      if (!user) {
        const localSeg: ServiceSegment = {
          id: segId,
          serviceId: activeServiceId,
          ownerId: 'local-preview',
          orderIndex: nextIndex,
          type: input.type,
          title: cleanTitle,
          speaker: cleanSpeaker,
          plannedDurationSec: cleanPlannedDuration,
          actualDurationSec: 0,
          stageNotes: cleanNotes,
          slides: sanitizedSlides,
        };
        setSegments((prev) => [...prev, localSeg]);
        return segId;
      }

      if (!activeServiceId) return null;
      const path = `services/${activeServiceId}/segments/${segId}`;
      try {
        await setDoc(doc(db, path), {
          serviceId: activeServiceId,
          ownerId: user.uid,
          orderIndex: nextIndex,
          type: input.type,
          title: cleanTitle,
          speaker: cleanSpeaker,
          plannedDurationSec: cleanPlannedDuration,
          actualDurationSec: 0,
          stageNotes: cleanNotes,
          slides: sanitizedSlides,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return segId;
      } catch (err) {
        reportFirestoreError(err, OperationType.CREATE, path);
        return null;
      }
    },
    [user, activeServiceId, segments.length, reportFirestoreError],
  );

  const updateSegmentDuration = useCallback(
    async (segmentId: string, plannedDurationSec: number) => {
      const clamped = Math.max(60, Math.min(18000, Math.round(plannedDurationSec)));
      if (!user) {
        setSegments((prev) =>
          prev.map((s) => (s.id === segmentId ? { ...s, plannedDurationSec: clamped } : s)),
        );
        return;
      }
      if (!activeServiceId) return;
      const path = `services/${activeServiceId}/segments/${segmentId}`;
      try {
        await updateDoc(doc(db, path), {
          plannedDurationSec: clamped,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [user, activeServiceId, reportFirestoreError],
  );

  const appendSlidesToSegment = useCallback(
    async (segmentId: string, newSlides: SlideItem[]) => {
      const target = segments.find((s) => s.id === segmentId);
      if (!target || newSlides.length === 0) return;
      const mergedSlides = clampSlides(
        [...target.slides, ...newSlides],
        FIELD_LIMITS.maxSegmentSlides,
      );
      if (!user) {
        setSegments((prev) =>
          prev.map((s) => (s.id === segmentId ? { ...s, slides: mergedSlides } : s)),
        );
        return;
      }
      if (!activeServiceId) return;
      const path = `services/${activeServiceId}/segments/${segmentId}`;
      try {
        await updateDoc(doc(db, path), {
          slides: mergedSlides,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [user, activeServiceId, segments, reportFirestoreError],
  );

  const deleteSegment = useCallback(
    async (segmentId: string) => {
      if (!user) {
        setSegments((prev) => prev.filter((s) => s.id !== segmentId));
        return;
      }
      if (!activeServiceId) return;
      const path = `services/${activeServiceId}/segments/${segmentId}`;
      try {
        await deleteDoc(doc(db, path));
      } catch (err) {
        reportFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [user, activeServiceId, reportFirestoreError],
  );

  const reorderSegments = useCallback(
    async (fromIndex: number, toIndex: number) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= segments.length ||
        toIndex >= segments.length
      ) {
        return;
      }
      const reordered = [...segments];
      const [moved] = reordered.splice(fromIndex, 1);
      reordered.splice(toIndex, 0, moved);
      const updated = reordered.map((seg, idx) => ({ ...seg, orderIndex: idx }));

      if (!user) {
        setSegments(updated);
        return;
      }
      if (!activeServiceId) return;
      try {
        const batch = writeBatch(db);
        updated.forEach((seg, idx) => {
          batch.update(doc(db, `services/${activeServiceId}/segments/${seg.id}`), {
            orderIndex: Math.min(200, idx),
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `services/${activeServiceId}/segments`);
      }
    },
    [user, activeServiceId, segments, reportFirestoreError],
  );

  const renameSegment = useCallback(
    async (segmentId: string, title: string) => {
      const clean = title.trim().slice(0, FIELD_LIMITS.segmentTitleMax);
      if (!clean) return;
      if (!user) {
        setSegments((prev) => prev.map((s) => (s.id === segmentId ? { ...s, title: clean } : s)));
        return;
      }
      if (!activeServiceId) return;
      const path = `services/${activeServiceId}/segments/${segmentId}`;
      try {
        await updateDoc(doc(db, path), {
          title: clean,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [user, activeServiceId, reportFirestoreError],
  );

  const replaceSegments = useCallback(
    async (nextSegments: ServiceSegment[]) => {
      const normalized = nextSegments.slice(0, 200).map((seg, idx) => ({
        ...seg,
        id: seg.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || makeSafeId('seg'),
        orderIndex: idx,
        serviceId: activeServiceId || seg.serviceId,
        ownerId: user?.uid || 'local-preview',
        title: (seg.title || '').trim().slice(0, FIELD_LIMITS.segmentTitleMax) || 'Untitled Segment',
        speaker: (seg.speaker || '').slice(0, FIELD_LIMITS.speakerMax),
        plannedDurationSec: Math.max(
          60,
          Math.min(18000, Math.round(seg.plannedDurationSec || 60)),
        ),
        actualDurationSec: Math.max(0, Math.min(18000, Math.round(seg.actualDurationSec || 0))),
        stageNotes: (seg.stageNotes || '').slice(0, FIELD_LIMITS.stageNotesMax),
        slides: clampSlides(seg.slides, FIELD_LIMITS.maxSegmentSlides),
      }));

      // Optimistically update local list immediately for instant undo/redo feel
      setSegments(normalized);
      if (!user || !activeServiceId) return;

      try {
        const batch = writeBatch(db);
        const existingIds = new Set(segments.map((s) => s.id));
        const nextIds = new Set(normalized.map((s) => s.id));
        for (const existing of segments) {
          if (!nextIds.has(existing.id)) {
            batch.delete(doc(db, `services/${activeServiceId}/segments/${existing.id}`));
          }
        }
        normalized.forEach((seg, idx) => {
          const segRef = doc(db, `services/${activeServiceId}/segments/${seg.id}`);
          if (existingIds.has(seg.id)) {
            // Existing doc: update only allowed mutable fields so createdAt & ownerId stay unchanged.
            batch.update(segRef, {
              orderIndex: idx,
              type: seg.type,
              title: seg.title,
              speaker: seg.speaker,
              plannedDurationSec: seg.plannedDurationSec,
              actualDurationSec: seg.actualDurationSec,
              stageNotes: seg.stageNotes,
              slides: seg.slides,
              updatedAt: serverTimestamp(),
            });
          } else {
            // New or restored doc (e.g., undo delete, paste, duplicate): satisfy allow create rules.
            batch.set(segRef, {
              serviceId: activeServiceId,
              ownerId: user.uid,
              orderIndex: idx,
              type: seg.type,
              title: seg.title,
              speaker: seg.speaker,
              plannedDurationSec: seg.plannedDurationSec,
              actualDurationSec: seg.actualDurationSec,
              stageNotes: seg.stageNotes,
              slides: seg.slides,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        });
        await batch.commit();
      } catch (err) {
        reportFirestoreError(err, OperationType.UPDATE, `services/${activeServiceId}/segments`);
      }
    },
    [user, activeServiceId, segments, reportFirestoreError],
  );

  const addLibraryItem = useCallback(
    async (input: Omit<LibraryItem, 'id' | 'ownerId'>) => {
      const libId = makeSafeId('lib');
      const cleanTitle =
        input.title.trim().slice(0, FIELD_LIMITS.segmentTitleMax) || 'Untitled Library Item';
      const cleanSubtitle = (input.subtitle || '').slice(0, FIELD_LIMITS.segmentTitleMax);
      const sanitizedSlides = clampSlides(input.slides, FIELD_LIMITS.maxLibrarySlides);
      if (!user) {
        setLibrary((prev) => [
          {
            id: libId,
            ownerId: 'local-preview',
            category: input.category,
            title: cleanTitle,
            subtitle: cleanSubtitle,
            slides: sanitizedSlides,
          },
          ...prev,
        ]);
        return libId;
      }

      const path = `library/${libId}`;
      try {
        await setDoc(doc(db, path), {
          ownerId: user.uid,
          category: input.category,
          title: cleanTitle,
          subtitle: cleanSubtitle,
          slides: sanitizedSlides,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return libId;
      } catch (err) {
        reportFirestoreError(err, OperationType.CREATE, path);
        return null;
      }
    },
    [user, reportFirestoreError],
  );

  const deleteLibraryItem = useCallback(
    async (itemId: string) => {
      if (!user) {
        setLibrary((prev) => prev.filter((i) => i.id !== itemId));
        return;
      }
      const path = `library/${itemId}`;
      try {
        await deleteDoc(doc(db, path));
      } catch (err) {
        reportFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [user, reportFirestoreError],
  );

  const activeService = services.find((s) => s.id === activeServiceId) ?? services[0] ?? null;

  return {
    user,
    authReady,
    profile,
    services,
    activeService,
    activeServiceId,
    setActiveServiceId,
    segments,
    library,
    cloudLoading,
    seeding,
    authError,
    clearAuthError,
    handleSignIn,
    handleSignOut,
    updatePreferences,
    seedStarterService,
    createService,
    addSegmentToService,
    appendSlidesToSegment,
    updateSegmentDuration,
    deleteSegment,
    reorderSegments,
    renameSegment,
    replaceSegments,
    addLibraryItem,
    deleteLibraryItem,
  };
}
