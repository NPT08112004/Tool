/**
 * uid-json-extract.js — MAIN world, loaded before interceptor.js
 * Extracts likely Facebook numeric user/page IDs from JSON-like response text.
 * Heuristic regex-based (no full JSON parse) for speed on large bodies.
 */
(function (global) {
  'use strict';

  /** GraphQL / REST field names whose numeric values are commonly profile or entity IDs */
  var UID_FIELD_NAMES = [
    'id',
    'actorId', 'actor_id', 'actorID',
    'profile_id', 'profileId', 'profileID',
    'userID', 'userId', 'user_id',
    'ownerID', 'owner_id', 'ownerId',
    'authorID', 'author_id', 'authorId',
    'sender_id', 'senderId', 'senderID',
    'viewer_id', 'viewerId', 'viewerID',
    'node_id', 'nodeId', 'nodeID',
    'reactorID', 'reactorId', 'reactor_id',
    'commenterID', 'commenterId', 'commenter_id',
    'memberID', 'memberId', 'member_id',
    'recipientId', 'recipient_id', 'recipientID',
    'inviteeId', 'invitee_id', 'inviteeID',
    'invitedById', 'invited_by_id',
    'subject_id', 'subjectId', 'subjectID',
    'target_id', 'targetId', 'targetID',
    'fbid', 'fbid_v2', 'legacy_fbid_id',
    'facebook_id', 'facebookId',
    'message_sender_id', 'messageSenderId',
    'peer_id', 'peerId', 'peerID',
    'tracked_user_id', 'trackedUserId',
    'admin_id', 'adminId', 'adminID',
    'pageAdminId', 'pageAdminID', 'page_admin_id',
    'from_id', 'fromId', 'fromID',
    'to_id', 'toId', 'toID',
    'page_id', 'pageId', 'pageID',
    'feed_actor_id', 'feedActorId',
    'creatorId', 'creatorID', 'creator_id',
    'posterId', 'posterID', 'poster_id',
    'groupId', 'groupID', 'group_id',
    'eventId', 'eventID', 'event_id',
    'participantId', 'participantID', 'participant_id',
    'followerId', 'followerID', 'follower_id',
    'responseId', 'responseID', 'response_id',
    'entityId', 'entityID', 'entity_id',
    'ownerId',
  ];

  function uniq(arr) {
    var s = new Set();
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      if (s.has(arr[i])) continue;
      s.add(arr[i]);
      out.push(arr[i]);
    }
    return out;
  }

  UID_FIELD_NAMES = uniq(UID_FIELD_NAMES);

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /** "field": "123456789012345" */
  var STRING_FIELD_RE = (function () {
    var keys = UID_FIELD_NAMES.map(function (n) {
      return '"' + escapeRegex(n) + '"';
    });
    return new RegExp(
      '(?:' + keys.join('|') + ')\\s*:\\s*"(\\d{6,20})"',
      'g'
    );
  })();

  /** "field": 123456789012345 (minified JSON — no quotes around number) */
  var NUMERIC_FIELD_RE = (function () {
    var keys = UID_FIELD_NAMES.map(function (n) {
      return '"' + escapeRegex(n) + '"';
    });
    return new RegExp(
      '(?:' + keys.join('|') + ')\\s*:\\s*(\\d{6,20})(?=\\s*[,}\\]])',
      'g'
    );
  })();

  /** Explicit GraphQL-style global id in a string */
  var TYPED_GLOBAL_RE = new RegExp(
    '"(?:id|actor_id|profile_id|user_id)"\\s*:\\s*"(?:User|Profile|ProfileUser):(\\d{6,20})"',
    'gi'
  );

  /** Scan "id":"<base64>" only — numeric ids handled elsewhere */
  var RELAY_CANDIDATE_RE = /"id"\s*:\s*"([^"]+)"/g;

  function isLikelyNumericEntityId(uid) {
    if (!/^\d{6,20}$/.test(uid)) return false;
    return true;
  }

  /** Set lookup cho UID field names (dùng trong recursive traversal). */
  var UID_FIELD_SET = (function () {
    var s = new Set();
    for (var i = 0; i < UID_FIELD_NAMES.length; i++) s.add(UID_FIELD_NAMES[i]);
    return s;
  })();

  /**
   * Recursive JSON traversal (stack-based, tránh stack overflow).
   * Chỉ gọi cho payload nhỏ (< 300 KB) để tránh ảnh hưởng hiệu năng.
   */
  function walkParsedJson(root, seenSet, outArr) {
    if (!root || typeof root !== 'object') return;
    var stack = [root];
    var iters = 0;
    while (stack.length && ++iters < 100000) {
      var node = stack.pop();
      if (Array.isArray(node)) {
        var lim = Math.min(node.length, 2000);
        for (var ai = 0; ai < lim; ai++) {
          if (node[ai] && typeof node[ai] === 'object') stack.push(node[ai]);
        }
        continue;
      }
      var keys = Object.keys(node);
      for (var ki = 0; ki < keys.length; ki++) {
        var k = keys[ki];
        var v = node[k];
        if (UID_FIELD_SET.has(k)) {
          var s = typeof v === 'string' ? v : (typeof v === 'number' ? String(Math.floor(v)) : null);
          if (s && isLikelyNumericEntityId(s) && !seenSet.has(s)) {
            seenSet.add(s);
            outArr.push(s);
          }
        }
        if (v && typeof v === 'object') stack.push(v);
      }
    }
  }

  function tryDecodeRelayGlobalId(idStr) {
    if (!idStr || idStr.length < 12) return null;
    if (/^\d+$/.test(idStr)) return null;
    if (!/^[A-Za-z0-9+/=_-]+$/.test(idStr)) return null;
    try {
      var normalized = idStr.replace(/-/g, '+').replace(/_/g, '/');
      var mod4 = normalized.length % 4;
      if (mod4 === 1) return null;
      if (mod4 === 2) normalized += '==';
      else if (mod4 === 3) normalized += '=';
      var dec = atob(normalized);
      var m = /^(?:User|Profile|ProfileUser):(\d{6,20})$/.exec(dec);
      return m ? m[1] : null;
    } catch (e) {
      return null;
    }
  }

  /**
   * Strips common anti-XSSI / JSONP prefixes Facebook and CDNs sometimes use.
   */
  function stripTransportPrefix(raw) {
    var t = raw;
    if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
    t = t.trimStart();
    if (t.startsWith('for (;;);')) t = t.slice('for (;;);'.length).trimStart();
    else if (t.startsWith('while(1);')) t = t.slice('while(1);'.length).trimStart();
    else if (t.startsWith('while(true);')) t = t.slice('while(true);'.length).trimStart();
    else if (t.startsWith(")]}',")) t = t.slice(")]}',".length).trimStart();
    return t;
  }

  /**
   * @param {string} text
   * @returns {string[]}
   */
  function extractUidStringsFromJsonText(text) {
    if (!text || text.length < 10) return [];

    var t = stripTransportPrefix(text);
    var first = t.trimStart()[0];
    if (first !== '{' && first !== '[') return [];

    var seen = new Set();
    var out = [];

    function add(uid) {
      if (!uid || !isLikelyNumericEntityId(uid)) return;
      if (seen.has(uid)) return;
      seen.add(uid);
      out.push(uid);
    }

    var m;
    STRING_FIELD_RE.lastIndex = 0;
    while ((m = STRING_FIELD_RE.exec(t)) !== null) {
      add(m[1]);
    }

    NUMERIC_FIELD_RE.lastIndex = 0;
    while ((m = NUMERIC_FIELD_RE.exec(t)) !== null) {
      add(m[1]);
    }

    TYPED_GLOBAL_RE.lastIndex = 0;
    while ((m = TYPED_GLOBAL_RE.exec(t)) !== null) {
      add(m[1]);
    }

    RELAY_CANDIDATE_RE.lastIndex = 0;
    while ((m = RELAY_CANDIDATE_RE.exec(t)) !== null) {
      var relay = tryDecodeRelayGlobalId(m[1]);
      if (relay) add(relay);
    }

    // Recursive JSON parse cho payload nhỏ — bắt nested objects mà regex bỏ sót
    if (t.length < 300000) {
      try {
        var parsed = JSON.parse(t);
        walkParsedJson(parsed, seen, out);
      } catch (_) { /* không phải JSON hợp lệ hoặc lỗi parse — bỏ qua */ }
    }

    return out;
  }

  global.__fbUidJsonExtract = {
    extractUidStringsFromJsonText: extractUidStringsFromJsonText,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
