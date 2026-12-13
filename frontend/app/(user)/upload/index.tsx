import { useState } from 'react';
import { MissionProvider } from '../../../src/missions/MissionProvider';
import { UploadForm } from '../../../src/missions/UploadForm';
import { Label } from '../../../src/components/UI';
import { media } from '../../../src/player/Media';
import { Screen } from '../../../src/player/Screen';

// The Upload tab: a plain upload with the tab bar visible. Mission submissions use /missions/submit.
export default function UploadTab() {
  const [round, setRound] = useState(0);
  return <MissionProvider>
    <Screen title="Upload">
      <Label style={media.sub}>Share an original recording from the festival. It shows up on the map and in Replay.</Label>
      <UploadForm key={round} again={() => setRound(r => r + 1)} />
    </Screen>
  </MissionProvider>;
}
