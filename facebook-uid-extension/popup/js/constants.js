/** @module Shared keys and static tables for the popup. */

export const STORAGE_KEY = "fb_uid_sessions";
export const TAGS_KEY = "fb_uid_tags";
/** Kho UID đã từng quét (persist). Bộ lọc ẩn dùng snapshot lúc mở popup — lần mở sau mới ẩn trùng. */
export const SCANNED_UIDS_KEY = "fb_uid_scanned_uids";
export const SCANNED_HIDE_PREF_KEY = "fb_uid_hide_scanned_dupes";
/** Cấu hình POST lên API Node → MongoDB (tuỳ chọn). */
export const MONGO_SYNC_KEY = "fb_uid_mongo_api";

export const DASHBOARD_SNAPSHOT_KEY = "fbUidDashboardSnapshot";
/** Snapshot cho comment-stats.html (BL theo link bài). */
export const COMMENT_STATS_SNAPSHOT_KEY = "fbUidCommentStatsSnapshot";
/** UID đã nhắn trên trang thống kê BL (comment-stats); có xuất/nhập JSON. */
export const FB_COMMENT_MESSAGED_UIDS_KEY = "fbUidCommentMessagedUidsV1";
export const TEAM_TAGS_SCHEMA = "fb_uid_team_tags@v1";

export const REACTION_EMOJI = {
  LIKE: "👍", LOVE: "❤️", HAHA: "😆", WOW: "😮",
  SAD: "😢", ANGRY: "😡", CARE: "🤗", ALL: "😍",
};

/** Nhãn dùng để đánh dấu đã gửi tin nhắn (lọc tab “Chưa nhắn”). / Tag for “already messaged” (use with Not messaged tab). */
export const MESSAGED_TAG_NAME = "Đã nhắn";

export const PREDEFINED_TAGS = [
  { name: "VIP",         cls: "tag-vip"       },
  { name: "Khách hàng",  cls: "tag-khachhang" },
  { name: "Tiềm năng",   cls: "tag-tiemnang"  },
  { name: "Đã liên hệ",  cls: "tag-dalienhe"  },
  { name: MESSAGED_TAG_NAME, cls: "tag-danhan" },
  { name: "Quan trọng",  cls: "tag-quantrong" },
];

export const PAGE_TYPE_INFO = {
  friends:            { icon: "👥", label: "Danh sách bạn bè" },
  friend_requests:  { icon: "📬", label: "Lời mời kết bạn" },
  friend_suggestions: { icon: "💡", label: "Gợi ý kết bạn" },
  friends_labels:     { icon: "🏷️", label: "Danh sách bạn (nhãn)" },
  group_members:    { icon: "👤", label: "Thành viên nhóm" },
  group:              { icon: "🏘️", label: "Nhóm Facebook" },
  event_attendees:    { icon: "📅", label: "Người tham dự sự kiện" },
  event:              { icon: "📅", label: "Sự kiện" },
  followers:          { icon: "➕", label: "Người theo dõi" },
  following:          { icon: "➕", label: "Đang theo dõi" },
  people:             { icon: "🧑‍🤝‍🧑", label: "Thư mục People" },
  watch:              { icon: "📺", label: "Watch" },
  reels:              { icon: "🎬", label: "Reels" },
  marketplace:        { icon: "🛒", label: "Marketplace" },
  search:             { icon: "🔎", label: "Tìm kiếm" },
  photo:              { icon: "🖼️", label: "Ảnh / Bình luận" },
  post:               { icon: "📝", label: "Bài viết" },
  other:              { icon: "🔍", label: "Trang Facebook" },
};

export const TARGET_PLACEHOLDER = {
  followers:        "username hoặc URL profile (vd: nguyen.van.a)",
  following:        "username hoặc URL profile",
  group_members:    "Group ID hoặc URL nhóm (vd: 123456789)",
  event_going:      "Event ID hoặc URL sự kiện",
  event_interested: "Event ID hoặc URL sự kiện",
  custom:           "Dán URL Facebook bất kỳ...",
};
