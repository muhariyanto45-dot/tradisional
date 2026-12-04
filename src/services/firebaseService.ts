import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  getFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { BiomeType, WeatherCondition, WorldBuilding, WorldData, WorldProp } from '../types/game';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export interface CloudWorldSummary {
  id: string;
  ownerId: string;
  ownerName: string;
  name: string;
  originLabel: string;
  biome: BiomeType;
  scaleRatio: number;
  width: number;
  height: number;
  visibility: 'private' | 'public';
  weather: WeatherCondition;
  timeOfDay: number;
  chunkCount: number;
  buildingCount: number;
  lat: number;
  lng: number;
}

export function subscribeToAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  const res = await signInWithPopup(auth, provider);
  const user = res.user;
  const userPath = `users/${user.uid}`;
  try {
    await setDoc(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        displayName: (user.displayName || 'Commander').slice(0, 48),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: false }
    ).catch(async () => {
      await setDoc(
        doc(db, 'users', user.uid),
        {
          uid: user.uid,
          displayName: (user.displayName || 'Commander').slice(0, 48),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    });
  } catch (err) {
    console.warn('Profile sync notice:', err);
  }
  void userPath;
  return user;
}

export async function signOutPlayer(): Promise<void> {
  await signOut(auth);
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96);
  return cleaned || `world_${Date.now()}`;
}

export async function saveWorldToCloud(
  world: WorldData,
  visibility: 'private' | 'public' = 'private'
): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with Google first to save worlds to the cloud.');
  }

  const worldId = sanitizeId(world.id);
  const TILE_SLICE = 1024;
  const chunkCount = Math.max(1, Math.ceil(world.tiles.length / TILE_SLICE));

  const batch = writeBatch(db);
  const worldRef = doc(db, 'worlds', worldId);

  batch.set(worldRef, {
    id: worldId,
    ownerId: user.uid,
    ownerName: (user.displayName || 'Commander').slice(0, 48),
    name: (world.name || 'Pixel World').slice(0, 80),
    originLabel: (world.originLabel || 'Real World').slice(0, 120),
    biome: world.biome,
    scaleRatio: Math.max(2, Math.min(50, Math.round(world.scaleRatio))),
    width: world.width,
    height: world.height,
    visibility,
    weather: world.weather,
    timeOfDay: world.timeOfDay,
    chunkCount,
    buildingCount: world.buildings.length,
    lat: Number.isFinite(world.lat) ? world.lat : 0,
    lng: Number.isFinite(world.lng) ? world.lng : 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  for (let c = 0; c < chunkCount; c++) {
    const start = c * TILE_SLICE;
    const end = start + TILE_SLICE;
    const chunkRef = doc(db, 'worlds', worldId, 'chunks', `chunk_${c}`);
    batch.set(chunkRef, {
      worldId,
      ownerId: user.uid,
      isPublic: visibility === 'public',
      chunkIndex: c,
      tiles: world.tiles.slice(start, end),
      elevation: world.elevation.slice(start, end),
      buildings: c === 0 ? world.buildings.slice(0, 200) : [],
      props: c === 0 ? world.props.slice(0, 600) : [],
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return worldId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `worlds/${worldId}`);
  }
}

export async function listCloudWorlds(): Promise<CloudWorldSummary[]> {
  const user = auth.currentUser;
  if (!user) return [];

  const worldsPath = 'worlds';
  try {
    const myQ = query(
      collection(db, worldsPath),
      where('ownerId', '==', user.uid),
      orderBy('updatedAt', 'desc')
    );
    const pubQ = query(
      collection(db, worldsPath),
      where('visibility', '==', 'public'),
      orderBy('updatedAt', 'desc')
    );
    const [mySnap, pubSnap] = await Promise.all([getDocs(myQ), getDocs(pubQ)]);
    const seen = new Set<string>();
    const results: CloudWorldSummary[] = [];

    for (const d of [...mySnap.docs, ...pubSnap.docs]) {
      if (seen.has(d.id)) continue;
      seen.add(d.id);
      const data = d.data() as CloudWorldSummary;
      results.push({ ...data, id: d.id });
    }
    return results;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, worldsPath);
  }
}

export async function loadWorldFromCloud(worldId: string): Promise<WorldData> {
  const worldPath = `worlds/${worldId}`;
  try {
    const metaSnap = await getDocFromServer(doc(db, 'worlds', worldId));
    if (!metaSnap.exists()) {
      throw new Error('Saved world not found.');
    }
    const meta = metaSnap.data() as CloudWorldSummary;
    const chunksSnap = await getDocs(
      query(collection(db, 'worlds', worldId, 'chunks'), orderBy('chunkIndex', 'asc'))
    );

    const tiles: number[] = [];
    const elevation: number[] = [];
    let buildings: WorldBuilding[] = [];
    let props: WorldProp[] = [];

    for (const ch of chunksSnap.docs) {
      const cdata = ch.data() as {
        tiles?: number[];
        elevation?: number[];
        buildings?: WorldBuilding[];
        props?: WorldProp[];
      };
      if (Array.isArray(cdata.tiles)) tiles.push(...cdata.tiles);
      if (Array.isArray(cdata.elevation)) elevation.push(...cdata.elevation);
      if (Array.isArray(cdata.buildings) && cdata.buildings.length > 0) {
        buildings = cdata.buildings;
      }
      if (Array.isArray(cdata.props) && cdata.props.length > 0) {
        props = cdata.props;
      }
    }

    return {
      id: meta.id,
      name: meta.name,
      originLabel: meta.originLabel,
      lat: meta.lat,
      lng: meta.lng,
      scaleRatio: meta.scaleRatio,
      width: meta.width,
      height: meta.height,
      biome: meta.biome,
      tiles,
      elevation,
      buildings,
      props,
      weather: meta.weather,
      timeOfDay: meta.timeOfDay,
      spawnX: Math.floor(meta.width / 2),
      spawnY: Math.floor(meta.height / 2),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, worldPath);
  }
}

export async function deleteCloudWorld(worldId: string): Promise<void> {
  const worldPath = `worlds/${worldId}`;
  try {
    const chunksSnap = await getDocs(collection(db, 'worlds', worldId, 'chunks'));
    const batch = writeBatch(db);
    chunksSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'worlds', worldId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, worldPath);
  }
}
