import {notice} from './notice';
// 讀取目前使用者的個人資料與最近紀錄；頁面共用。
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../data/apiRepo';
import { getRepo, useCurrentUser } from '../data';
import type { ScreeningRecord, SessionRecord, TrainingDays, UserProfile } from '../data/types';

export interface UserData {
  uid: string;
  profile: UserProfile;
  latestScreening: ScreeningRecord | null;
  sessions: SessionRecord[];
  trainingDays: TrainingDays;
}

export function useUserData(sessionLimit = 30, includeTrainingDays = false) {
  const user = useCurrentUser();
  const [data, setData] = useState<UserData | null>(null);
  const [error, setError] = useState('');
  const [limited,limit]=useState(false);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const repo = getRepo();
      limit(false);
      const [profile, latestScreening, sessions, trainingDays] = await Promise.all([
        repo.getProfile(user.uid),
        repo.getLatestScreening(user.uid),
        repo.listSessions(user.uid, sessionLimit),
        includeTrainingDays ? repo.trainingDays(user.uid).catch(e=>{
          if(!(e instanceof ApiError)||e.status!==404)throw e;
          limit(true);
          return {};
        }) : {},
      ]);
      if (!profile) throw new Error('找不到這位使用者，請重新選擇');
      setData({ uid: user.uid, profile, latestScreening, sessions, trainingDays });
      setError('');
    } catch (e) {
      setError(`讀取資料失敗：${notice(e)}`);
    } finally {
      setLoading(false);
    }
  }, [user, sessionLimit, includeTrainingDays]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, loading, reload,limited };
}
