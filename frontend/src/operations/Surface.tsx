import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { Profile } from '../../../contract/types';
import { ui } from '../theme';

export { default } from '../../app/organizer/diagnostics';
export function Workspace({ children }: { user: Profile; children: ReactNode }) {
  return <View style={ui.fill}>{children}</View>;
}
