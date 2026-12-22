# SelahCue Security Specification

## Data Invariants
1. User profiles under `/users/{userId}` can only be read, created, or updated by the verified authenticated user matching `userId == request.auth.uid`.
2. Every `/services/{serviceId}` document belongs strictly to `ownerId == request.auth.uid` and `ownerId` is immutable after creation.
3. Once a ServicePlan reaches `status == 'completed'`, no subsequent client updates are permitted (terminal state lock).
4. Every `/services/{serviceId}/segments/{segmentId}` document requires the parent `/services/{serviceId}` document to exist and be owned by `request.auth.uid`, with `serviceId` and `ownerId` immutable.
5. Every `/library/{itemId}` document belongs strictly to `ownerId == request.auth.uid`, with bounded `slides` arrays (`<= 40`).
6. All `createdAt` and `updatedAt` timestamps must match `request.time`; client-forged timestamps and shadow keys are rejected.

## Dirty Dozen Adversarial Payloads
1. Unauthenticated read/list on `/services` -> `PERMISSION_DENIED`
2. Cross-user read on `/users/{otherUid}` -> `PERMISSION_DENIED`
3. Unverified email write on `/services` (`email_verified == false`) -> `PERMISSION_DENIED`
4. Shadow field injection (`isAdmin: true`) on `/users/{uid}` create -> `PERMISSION_DENIED`
5. Identity spoofing (`ownerId: "victimUid"`) on `/services` create -> `PERMISSION_DENIED`
6. Forged `createdAt` timestamp (`!= request.time`) on `/services` create -> `PERMISSION_DENIED`
7. Oversized ID injection (`> 128` chars or invalid chars) on `/services/{badId}` -> `PERMISSION_DENIED`
8. Mutating `ownerId` during `/services/{id}` update -> `PERMISSION_DENIED`
9. Updating a service whose `status` is already `'completed'` -> `PERMISSION_DENIED`
10. Creating an orphaned segment under a non-existent or unowned `/services/{otherServiceId}/segments/{segId}` -> `PERMISSION_DENIED`
11. Value poisoning on `/library/{id}` (`slides` exceeding 40 items or invalid slide map shape) -> `PERMISSION_DENIED`
12. Blanket query scraping (`getDocs(collection(db, 'library'))` without `where('ownerId', '==', uid)`) -> `PERMISSION_DENIED`
