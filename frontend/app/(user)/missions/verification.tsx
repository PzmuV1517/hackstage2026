import { useState } from 'react';
import { ActivityIndicator, Image, View } from 'react-native';
import { router } from 'expo-router';
import { Check, CircleAlert, Coins, ExternalLink, LockKeyhole, RotateCw, Wallet } from 'lucide-react-native';
import Animated, { FadeIn, useReducedMotion, ZoomIn } from 'react-native-reanimated';
import { USE_MOCKS } from '../../../src/api';
import { Label } from '../../../src/components/UI';
import { openPost } from '../../../src/missions/MissionDetails';
import { useObjective } from '../../../src/missions/MissionProvider';
import { CreditCounter, DemoNote, LinkRow, Missing, Notice, number, Page } from '../../../src/missions/Shared';
import { message, paramsFor } from '../../../src/missions/model';
import { styles } from '../../../src/missions/styles';
import { Pill, Progress, Rise } from '../../../src/player/Media';
import { color, fonts, ui } from '../../../src/theme';

type State = 'complete' | 'pending' | 'processing' | 'failed';

function Step({ state, title, body, last, index }: {
  state: State; title: string; body: string; last: boolean; index: number;
}) {
  const reduced = useReducedMotion();
  const complete = state === 'complete';
  const accent = complete ? color.accent : state === 'processing' ? '#d589ff' : state === 'failed' ? color.sponsor : '#58545c';
  const Icon = complete ? Check : state === 'failed' ? CircleAlert : LockKeyhole;
  return <Animated.View entering={reduced ? undefined : FadeIn.delay(index * 70)} style={[ui.row, { alignItems: 'stretch', gap: 16 }]}>
    <View style={{ alignItems: 'center', gap: 4 }}>
      <Animated.View key={state} entering={reduced ? undefined : ZoomIn.delay(index * 55).springify().damping(17)}
        style={[styles.circle, { borderWidth: 1.5, borderColor: accent, backgroundColor: complete ? accent : '#1d1922',
          boxShadow: state === 'pending' ? 'none' : '0px 0px 19px ' + accent + '22' }]}>
        {state === 'processing' ? <ActivityIndicator size="small" color={accent} /> :
          <Icon color={complete ? color.bg : state === 'failed' ? accent : color.secondary} size={18} strokeWidth={2.5} />}
      </Animated.View>
      {!last && <View style={{ width: 2, flex: 1, backgroundColor: complete ? color.accent : '#3c3841', marginBottom: 4 }} />}
    </View>
    <View style={{ flex: 1, gap: 4, paddingBottom: last ? 0 : 25 }}>
      <Label style={{ fontFamily: fonts.heading, fontSize: 17, color: state === 'pending' ? color.secondary : color.text }}>{title}</Label>
      <Label style={[styles.body, { fontSize: 13, lineHeight: 18 }]}>{body}</Label>
    </View>
  </Animated.View>;
}

export default function Verification() {
  const { item, missing, error, refresh } = useObjective();
  const [issue, setIssue] = useState('');
  if (item?.kind !== 'tiktok') return <Page title="Verification">
    <Missing accountRequired error={item ? 'This mission doesn’t require TikTok verification.' : missing} />
  </Page>;
  const { claim, points, hashtags } = item.challenge;
  const params = paramsFor(item);
  const detail = () => router.dismissTo({ pathname: '/missions/detail', params });
  const status = claim?.status;
  const accepted = status === 'accepted';
  const passed = claim?.status === 'passed';
  const checking = status === 'checking';
  const failed = status === 'failed' || status === 'not_found';
  const total = passed ? claim.points + claim.viewPoints : 0;
  const review = passed ? 'Verified' : failed ? item.status : checking ? 'In review' : 'Awaiting submission';
  const explanation = claim?.reason || (passed ? 'Your post met the mission requirements.' :
    status === 'not_found' ? 'Check all hashtags and the linked account, then retry.' :
    failed ? 'Review the mission requirements and try again.' : checking ? 'Matching the post and checking the original video.' :
      'Crowdly will check your TikTok post and video together.');
  return <Page title="Verification">
    <View style={[styles.surface, ui.row, { padding: 10, gap: 13 }]}>
      <Image source={item.image} style={{ width: 76, height: 66, borderRadius: 12 }} />
      <View style={{ flex: 1, gap: 5 }}>
        <Label style={{ fontFamily: fonts.heading, fontSize: 17 }}>{item.title}</Label>
        <Label style={[styles.tag, { color: failed ? color.sponsor : passed ? color.accent : color.vip }]}>{review.toUpperCase()}</Label>
      </View>
    </View>
    <DemoNote>{passed ? 'Example result and credits from the festival preview.' :
      'Example status only. No real review runs in this preview.'}</DemoNote>
    {!!error && <Notice retry={refresh}>{error}</Notice>}
    <View style={{ paddingHorizontal: 7 }} accessibilityLiveRegion="polite">
      <Step index={0} title="Mission accepted" state={claim ? 'complete' : 'pending'} last={false}
        body={!claim ? 'Accept the mission before posting.' : hashtags.length ? hashtags.join(' ') : 'Mission added to your progress.'} />
      <Step index={1} title="Original video" state={!claim || accepted ? 'pending' : 'complete'} last={false}
        body={!claim || accepted ? 'Post on TikTok and choose the same video.' : USE_MOCKS ? 'Example submission' : 'Submitted to Crowdly.'} />
      <Step index={2} title="TikTok & content verification" body={explanation} last={false}
        state={passed ? 'complete' : failed ? 'failed' : checking ? 'processing' : 'pending'} />
      <Step index={3} title="Credit reward" last state={passed ? 'complete' : 'pending'}
        body={passed ? '+' + number(claim.points) + ' mission · +' + number(claim.viewPoints) + ' from views' :
          failed ? 'No credits awarded.' : number(points) + ' credits if verified'} />
    </View>
    {checking && <View style={styles.panel}>
      <Progress label={USE_MOCKS ? 'Review preview' : 'Checking your TikTok post…'} />
      <Label style={styles.small}>{USE_MOCKS ? 'This example stays in review. Completed shows a verified example.' :
        'You can leave this screen and check back under In Review.'}</Label>
    </View>}
    {passed && <Rise>
      <View style={[styles.panel, ui.row, { borderColor: '#566d25', backgroundColor: '#171c10', gap: 12 }]}>
        <Coins size={35} color={color.accent} />
        <View style={{ flex: 1 }}>
          <CreditCounter value={total} />
          <Label style={[styles.small, { color: color.accent }]}>{USE_MOCKS ? 'Example credits' : 'Credits earned'} · {number(claim.views)} views</Label>
        </View>
      </View>
      <Pill label="Credits Wallet" icon={Wallet} onPress={() => router.push('/missions/wallet')} />
      {!USE_MOCKS && claim.postUrl && <Pill secondary icon={ExternalLink} label="View on TikTok"
        onPress={() => openPost(claim.postUrl!).catch(e => setIssue(message(e)))} />}
      {!!issue && <Notice>{issue}</Notice>}
    </Rise>}
    {failed && <Pill label="Retry verification" icon={RotateCw} onPress={() =>
      router.replace({ pathname: '/missions/submit', params })} />}
    <LinkRow label={accepted ? 'Continue mission' : 'View mission'} onPress={detail} />
    <LinkRow label="Back to Missions" onPress={() => router.dismissTo('/missions')} />
  </Page>;
}
