import { memo } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { EMPTY_DRAFT, useDraftStore } from '../state/incidentDrafts';
import type { Incident } from '../types/incident';

interface IncidentRowProps {
  incident: Incident;
  bookmarked: boolean;
  onToggleBookmark: (id: string) => Promise<void>;
  acknowledging: boolean;
  ackError?: string;
  onAcknowledge: (id: string) => Promise<void>;
}

// memo + plain props (no useQueue): a row only re-renders when ITS incident or ITS
// bookmark flag changes, not on every clock tick / unrelated state change.
export const IncidentRow = memo(function IncidentRow({
  incident,
  bookmarked,
  onToggleBookmark,
  acknowledging,
  ackError,
  onAcknowledge,
}: IncidentRowProps) {
  const { expanded, note: draftNote } = useDraftStore((s) => s.drafts[incident.id] ?? EMPTY_DRAFT);
  const patchDraft = useDraftStore((s) => s.patch);
  // Optimistic: show ACK while the request is in flight, but only if still OPEN
  // (a live alert may have moved it to RESOLVED meanwhile).
  const status = acknowledging && incident.status === 'OPEN' ? 'ACK' : incident.status;

  return (
    <View style={styles.card} testID={`incident-row-${incident.id}`}>
      <View style={styles.topLine}>
        <View style={styles.badges}>
          <View
            style={[
              styles.severityBadge,
              incident.severity === 'P1'
                ? styles.p1Badge
                : incident.severity === 'P2'
                  ? styles.p2Badge
                  : styles.p3Badge,
            ]}
          >
            <Text style={styles.severityText}>{incident.severity}</Text>
          </View>
          <Text style={styles.idText}>{incident.id}</Text>
          <View
            testID={`status-badge-${incident.id}`}
            style={[
              styles.statusBadge,
              status === 'OPEN'
                ? styles.statusOpen
                : status === 'ACK'
                  ? styles.statusAck
                  : styles.statusResolved,
            ]}
          >
            <Text style={styles.statusText}>{status}</Text>
          </View>
        </View>
        <Pressable
          testID={`bookmark-button-${incident.id}`}
          accessibilityRole="button"
          accessibilityState={{ selected: bookmarked }}
          accessibilityLabel={bookmarked ? `Remove bookmark ${incident.id}` : `Bookmark ${incident.id}`}
          onPress={() => {
            void onToggleBookmark(incident.id);
          }}
          style={[styles.bookmarkBtn, bookmarked && styles.bookmarkBtnActive]}
          hitSlop={8}
        >
          <Text style={[styles.bookmarkText, bookmarked && styles.bookmarkTextActive]}>
            {bookmarked ? 'Saved' : 'Save'}
          </Text>
        </Pressable>
      </View>

      <Text style={styles.title} numberOfLines={1}>
        {incident.title}
      </Text>

      <View style={styles.metaRow}>
        <Text style={styles.service}>{incident.service}</Text>
        <Text style={styles.alerts}>{incident.alertCount} alerts</Text>
        <Pressable
          testID={`expand-button-${incident.id}`}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => patchDraft(incident.id, { expanded: !expanded })}
          hitSlop={8}
        >
          <Text style={styles.expandText}>{expanded ? 'Hide details' : 'Details & note'}</Text>
        </Pressable>
      </View>

      {incident.status === 'OPEN' ? (
        <View style={styles.ackRow}>
          <Pressable
            testID={`ack-button-${incident.id}`}
            accessibilityRole="button"
            accessibilityState={{ disabled: acknowledging, busy: acknowledging }}
            accessibilityLabel={`Acknowledge ${incident.id}`}
            disabled={acknowledging}
            onPress={() => {
              void onAcknowledge(incident.id);
            }}
            style={[styles.ackBtn, acknowledging && styles.ackBtnBusy]}
            hitSlop={8}
          >
            <Text style={styles.ackText}>
              {acknowledging ? 'Acknowledging…' : ackError ? 'Retry acknowledge' : 'Acknowledge'}
            </Text>
          </Pressable>
          {ackError ? (
            <Text testID={`ack-error-${incident.id}`} style={styles.ackError} numberOfLines={2}>
              {ackError}
            </Text>
          ) : null}
        </View>
      ) : null}

      {expanded ? (
        <View style={styles.details} testID={`incident-details-${incident.id}`}>
          <Text style={styles.summary}>{incident.summary}</Text>
          <TextInput
            testID={`note-input-${incident.id}`}
            value={draftNote}
            onChangeText={(text) => patchDraft(incident.id, { note: text })}
            placeholder="Add a quick triage note..."
            placeholderTextColor="#6B7785"
            style={styles.noteInput}
          />
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  ackRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  ackBtn: {
    borderWidth: 1,
    borderColor: '#3B82F6',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  ackBtnBusy: { opacity: 0.5 },
  ackText: { color: '#93C5FD', fontSize: 13, fontWeight: '600' },
  ackError: { flex: 1, color: '#F87171', fontSize: 12 },
  card: {
    backgroundColor: '#131922',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#253040',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 6,
  },
  topLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  severityBadge: {
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  p1Badge: {
    backgroundColor: '#4A1D24',
  },
  p2Badge: {
    backgroundColor: '#433019',
  },
  p3Badge: {
    backgroundColor: '#1E2D40',
  },
  severityText: {
    color: '#F3F6FA',
    fontSize: 11,
    fontWeight: '700',
  },
  idText: {
    color: '#8D9BAA',
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  statusBadge: {
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  statusOpen: {
    backgroundColor: '#3A1D24',
  },
  statusAck: {
    backgroundColor: '#1B3447',
  },
  statusResolved: {
    backgroundColor: '#163527',
  },
  statusText: {
    color: '#DCE4EE',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  bookmarkBtn: {
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#2B3646',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  bookmarkBtnActive: {
    borderColor: '#7AA2FF',
    backgroundColor: '#1A2740',
  },
  bookmarkText: {
    color: '#8D9BAA',
    fontSize: 12,
    fontWeight: '600',
  },
  bookmarkTextActive: {
    color: '#9FBEFF',
  },
  title: {
    color: '#F3F6FA',
    fontSize: 15,
    fontWeight: '600',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  service: {
    color: '#8D9BAA',
    fontSize: 12,
    flexShrink: 1,
  },
  alerts: {
    color: '#A7B4C2',
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  expandText: {
    color: '#7AA2FF',
    fontSize: 12,
    fontWeight: '600',
  },
  details: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#253040',
    gap: 8,
  },
  summary: {
    color: '#C2CDD9',
    fontSize: 13,
    lineHeight: 18,
  },
  noteInput: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2B3646',
    backgroundColor: '#0E131B',
    color: '#F3F6FA',
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
  },
});
