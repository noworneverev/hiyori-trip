import React from 'react';
import { IosActionSheet } from '../UI/IosPrimitives';

interface DeleteConfirmModalProps {
  tripTitle: string;
  isLastTrip: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  tripTitle,
  isLastTrip,
  onConfirm,
  onClose,
}) => {
  if (isLastTrip) {
    return (
      <IosActionSheet
        title="無法刪除最後一個行程"
        message="至少需保留一個行程。請先建立新行程，或編輯此行程。"
        options={[]}
        cancelLabel="知道了"
        onClose={onClose}
        zIndexClass="z-[90]"
      />
    );
  }

  return (
    <IosActionSheet
      title={`刪除「${tripTitle}」？`}
      message="將從本機與雲端刪除所有日程、相片與支出，且無法復原。"
      options={[
        {
          label: '刪除行程',
          tone: 'destructive',
          onClick: () => {
            onConfirm();
            onClose();
          },
        },
      ]}
      cancelLabel="取消"
      onClose={onClose}
      zIndexClass="z-[90]"
    />
  );
};
