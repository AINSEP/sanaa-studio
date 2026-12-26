/** Only the desktop shell asks the Studio page to list or save its open work. */
export const desktopLeaveChannel = 'sanaa:leave';
export type DesktopLeaveRequest = 'inspect' | 'save';
export type DesktopLeaveReply = readonly string[] | boolean;
export type DesktopLeaveBridge = {
  onLeaveRequest(handle: (request: DesktopLeaveRequest) => Promise<DesktopLeaveReply>): void;
};
