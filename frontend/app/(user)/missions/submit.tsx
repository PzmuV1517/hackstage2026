import { Redirect } from 'expo-router';
import { useObjective } from '../../../src/missions/MissionProvider';
import { Missing, Notice, Page } from '../../../src/missions/Shared';
import { UploadForm } from '../../../src/missions/UploadForm';

export default function SubmitVideo() {
  const mission = useObjective();
  const { item, missing, generic, fromMap, error, refresh } = mission;
  if (generic) return <Redirect href="/upload" />;
  return <Page title="Submit video" fromMap={fromMap}>
    {!item ? <Missing error={missing} accountRequired /> : <>
      {item.kind === 'tiktok' && !!error && <Notice retry={refresh}>{error}</Notice>}
      <UploadForm key={item.key} mission={mission} />
    </>}
  </Page>;
}
