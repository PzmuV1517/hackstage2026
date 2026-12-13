import { useObjective } from '../../../src/missions/MissionProvider';
import { Missing, Notice, Page } from '../../../src/missions/Shared';
import { UploadForm } from '../../../src/missions/UploadForm';

export default function SubmitVideo() {
  const { item, missing, generic, fromMap, error, refresh } = useObjective();
  return <Page title={generic ? 'Upload video' : 'Submit video'} fromMap={fromMap}>
    {!generic && !item ? <Missing error={missing} accountRequired /> : <>
      {item?.kind === 'tiktok' && !!error && <Notice retry={refresh}>{error}</Notice>}
      <UploadForm key={item?.key} item={item} />
    </>}
  </Page>;
}
