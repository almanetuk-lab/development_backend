// import dotenv from "dotenv";
// import { v4 as uuidv4 } from "uuid";
// import { createClient } from "@supabase/supabase-js";
// import { io, onlineUsers, sendNotification } from "../server.js";
// import { pool } from "../config/db.js";
// import { searchUsers } from "../config/db.js";
// import cloudinary from "../config/cloudinaryConfig.js";
// import { createNotification } from "./notificationController.js";
// import { getRecentChats as dbGetRecentChats } from "../config/db.js";
// dotenv.config();

// // ✅ Initialize Supabase

// // ---------------- Health Check ----------------
// export const healthCheck = (req, res) => {
//   return res.json({ status: "Server running ✅" });
// };
// export const uploadFile = async (req, res) => {
//   try {
//     // ✅ Multer will give us req.file (buffer included)
//     if (!req.file) {
//       return res.status(400).json({ error: "No file received" });
//     }

//     const contentType = req.file.mimetype;

//     const stream = cloudinary.uploader.upload_stream(
//       {
//         folder: "chat_uploads",
//         resource_type: "auto",
//         public_id: uuidv4(),
//       },
//       (error, uploadResult) => {
//         if (error) {
//           console.error("Cloudinary error:", error);
//           return res.status(500).json({ error: "Upload failed" });
//         }

//         // ✅ Return Cloudinary URL to frontend
//         return res.json({
//           message: "File uploaded successfully ✅",
//           url: uploadResult.secure_url,
//         });
//       },
//     );

//     // ✅ Send buffer to Cloudinary
//     stream.end(req.file.buffer);
//   } catch (err) {
//     console.error("Upload Error:", err);
//     return res.status(500).json({ error: "Upload failed" });
//   }
// };

// // ---------------- Get All Users ----------------
// export const getAllUsers = async (req, res) => {
//   try {
//     const searchTerm = req.query.search || "";

//     if (!searchTerm.trim()) {
//       return res.status(200).json([]);
//     }

//     const users = await searchUsers(searchTerm);

//     return res.status(200).json(users);
//   } catch (err) {
//     console.error("❌ Error searching users:", err);
//     res.status(500).json({ error: "Server error while searching users" });
//   }
// };

// export const getMessagesForUser = async (req, res) => {
//   try {
//     const { userId } = req.params; // chat partner ID
//     const { myUserId } = req.query; // logged-in user ID   // get it from token

//     // ✅ 1️⃣ Validation
//     if (!userId || !myUserId) {
//       return res.status(400).json({ error: "Missing userId or myUserId" });
//     }

//     // ✅ 2️⃣ Fetch all messages between two users (sorted oldest → newest)
//     const { rows } = await pool.query(
//       `SELECT * FROM messages
//        WHERE (sender_id = $1 AND receiver_id = $2)
//           OR (sender_id = $2 AND receiver_id = $1)
//        ORDER BY created_at ASC`,
//       [myUserId, userId],
//     );

//     // ✅ 3️⃣ Mark all unread messages as read (for logged-in user)
//     await pool.query(
//       `UPDATE messages
//        SET is_read = TRUE
//        WHERE receiver_id = $1
//          AND sender_id = $2
//          AND is_read = FALSE`,
//       [myUserId, userId],
//     );

//     // ✅ 4️⃣ Return messages (frontend can now display updated messages)
//     return res.status(200).json(rows);
//   } catch (error) {
//     console.error("Error fetching messages:", error.message);
//     return res.status(500).json({ error: "Failed to fetch messages" });
//   }
// };

// // 🟢 Send a new message + create notification
// export const getAllMessages = async (req, res) => {
//   try {
//     const { sender_id, receiver_id, content, attachment_url } = req.body;

//     // ✅ 1️⃣ Validation
//     if (!sender_id || !receiver_id || (!content && !attachment_url)) {
//       return res.status(400).json({
//         error:
//           "sender_id, receiver_id and at least one of content or attachment_url are required",
//       });
//     }

//     // ✅ 2️⃣ Insert new message (is_read default = false)
//     const { rows } = await pool.query(
//       `INSERT INTO messages (sender_id, receiver_id, content, attachment_url, is_read)
//        VALUES ($1, $2, $3, $4, $5)
//        RETURNING *`,
//       [sender_id, receiver_id, content, attachment_url, false],
//     );

//     const savedMessage = rows[0];

//     const queryToGetSenderName = `SELECT first_name,last_name FROM profiles WHERE user_id = $1`;
//     const senderNameResult = await pool.query(queryToGetSenderName, [
//       sender_id,
//     ]);

//     const senderFullName = `${senderNameResult.rows[0].first_name} ${senderNameResult.rows[0].last_name}`;

//     // ✅ 3️⃣ Emit new message to all connected sockets (real-time chat)
//     io.emit("new_message", savedMessage);
//     // ✅ Send message ONLY to sender & receiver

//      // ✅ 4️⃣ If receiver is online, send real-time message notification
//     const receiverSocketId = onlineUsers.get(receiver_id);
//     if (receiverSocketId) {
//       io.to(receiverSocketId).emit("message_notification", {
//         from: sender_id,
//         message: content || "📎 Attachment",
//         timestamp: savedMessage.created_at,
//       });
//     }

//     // ✅ 5️⃣ Insert persistent notification in DB (for bell icon)
//     await pool.query(
//       `INSERT INTO notifications (user_id, title, message, type, is_read, created_at)
//        VALUES ($1, $2, $3, $4, FALSE, NOW())`,
//       [
//         receiver_id,
//         "New Message 💬",
//         `${senderFullName} sent you a new message.`,
//         "Message", // type of notification
//       ],
//     );
//        // console.log(`💬 Message from ${senderFullName} to user ${receiver_id}: ${content || 'Attachment'}`);
//     // ✅ 6️⃣ Return saved message
//     return res.status(201).json(savedMessage);
//   } catch (error) {
//     console.error("Error saving message:", error.message);
//     return res.status(500).json({ error: "Failed to save message" });
//   }
// };

// // ---------------- Add Reaction ----------------
// export const addReaction = async (req, res) => {
//   const { message_id, user_id, emoji } = req.body;

//   if (!message_id || !user_id || !emoji) {
//     return res.status(400).json({
//       error: "message_id, user_id, and emoji are required",
//     });
//   }

//   try {
//     // 1️⃣ Save or update the reaction
//     const { rows } = await pool.query(
//       `INSERT INTO reactions (message_id, user_id, emoji)
//        VALUES ($1, $2, $3)
//        ON CONFLICT (message_id, user_id)
//        DO UPDATE SET emoji = EXCLUDED.emoji
//        RETURNING *`,
//       [message_id, user_id, emoji],
//     );

//     const reaction = rows[0];

//     // 2️⃣ Get sender and receiver info from message
//     const msgQuery = await pool.query(
//       `SELECT sender_id, receiver_id FROM messages WHERE id = $1`,
//       [message_id],
//     );

//     if (msgQuery.rows.length === 0)
//       return res.status(404).json({ error: "Message not found" });

//     const message = msgQuery.rows[0];
//     const receiverId =
//       message.sender_id === user_id ? message.receiver_id : message.sender_id;
//     ////
//     const userResult = await pool.query(
//       `SELECT first_name, last_name FROM profiles WHERE user_id = $1`,
//       [user_id],
//     );

//     const senderFullName = userResult.rows.length
//       ? `${userResult.rows[0].first_name} ${userResult.rows[0].last_name}`
//       : `User ${user_id}`;
//     /////
//     /////
//     const notificationMessage = `${senderFullName} reacted with "${emoji}" on your message.`;

//    // 3️⃣ Create notification (DB + bell icon)
//     await createNotification(
//       receiverId,
//       "New Reaction 💬",
//       notificationMessage,
//       "reaction",
//     );

//     // 4️⃣ Send real-time notification if receiver online
//     const socketId = onlineUsers.get(receiverId);
//     if (socketId) {
//       io.to(socketId).emit("new_notification", {
//         title: "New Reaction 💬",
//         message: notificationMessage,
//         reaction,
//       });

//       // optional: also send reaction update
//       io.to(socketId).emit("new_reaction", reaction);
//     }

//     console.log(`💬 Reaction added by user ${notificationMessage} -> ${emoji}`);
//     return res.json({ success: true, reaction });
//   } catch (error) {
//     console.error("❌ Error saving reaction:", error.message);
//     return res.status(500).json({ error: "Failed to save reaction" });
//   }
// };

// // ---------------- Get All Reactions ----------------
// export const getAllReactions = async (req, res) => {
//   try {
//     const { rows } = await pool.query(
//       "SELECT * FROM reactions ORDER BY timestamp DESC",
//     );
//     return res.json(rows);
//   } catch (error) {
//     console.error("❌ Error fetching reactions:", error.message);
//     return res.status(500).json({ error: "Failed to fetch reactions" });
//   }
// };

// // ---------------- Get Recent Chats ----------------
// export const getRecentChats = async (req, res) => {
//   try {
//     const { myUserId } = req.params;

//     if (!myUserId) {
//       return res.status(400).json({ error: "Missing myUserId" });
//     }

//     const chats = await dbGetRecentChats(myUserId);

//     return res.status(200).json(chats);
//   } catch (err) {
//     console.error("❌ Error loading recent chats:", err);
//     return res.status(500).json({ error: "Failed to load recent chats" });
//   }
// };

// // ---------------- Delete Message ----------------
// export const deleteMessage = async (req, res) => {
//   try {
//     const messageId = req.params.id;
//     const userId = req.query.userId;

//     if (!messageId || !userId) {
//       return res.status(400).json({ error: "Missing messageId or userId" });
//     }

//     // Check if message exists
//     const msg = await pool.query("SELECT * FROM messages WHERE id = $1", [
//       messageId,
//     ]);

//     if (msg.rows.length === 0) {
//       return res.status(404).json({ error: "Message not found" });
//     }

//     // Only sender can delete
//     if (String(msg.rows[0].sender_id) !== String(userId)) {
//       return res
//         .status(403)
//         .json({ error: "Not allowed to delete this message" });
//     }

//     // Delete the message
//     const deleted = await pool.query(
//       "DELETE FROM messages WHERE id = $1 RETURNING *",
//       [messageId],
//     );

//     // Emit real-time delete event
//     io.emit("message_deleted", { id: messageId });

//     return res.status(200).json({
//       success: true,
//       deleted: deleted.rows[0],
//     });
//   } catch (err) {
//     console.error("Delete message error:", err);
//     return res.status(500).json({ error: "Failed to delete message" });
//   }
// };

import dotenv from "dotenv";
import { v4 as uuidv4 } from "uuid";
import { io } from "../server.js";
import { pool } from "../config/db.js";
import { logAuditEvent } from "../utils/auditLogger.js";
import {
  searchUsers,
  getRecentChats as dbGetRecentChats,
} from "../config/db.js";
import { uploadToSupabase } from "../utils/supabaseUpload.js";
import { createNotification } from "./notificationController.js";
import { trackMessageActivity } from "../services/trustService.js";
import { runAiConversation } from "../services/aiAgentService.js";
import { checkContent, recordFlag } from "../services/contentModerationService.js";
import { unavailableSql, RECIPIENT_UNAVAILABLE_CODE } from "../utils/banRules.js";
import { mutedPayload } from "../utils/moderationRules.js";
import { getActiveMute } from "../services/autoModerationService.js";
import { getUserPlanMessagingState } from "../services/planEligibilityService.js";
import { MESSAGING_GENDER_BLOCKED_CODE } from "../utils/messagingPermissions.js";
import {
  ConversationLimitError,
  executeWithConversationLimits,
} from "../services/conversationLimitService.js";

const recipientUnavailable = (res) =>
  res.status(403).json({
    code: RECIPIENT_UNAVAILABLE_CODE,
    error: "This member is no longer available.",
  });

dotenv.config();

// ---------------- Mute Status ----------------
export const getMuteStatus = async (req, res) => {
  try {
    const mute = await getActiveMute(req.user.id);
    return res.status(200).json({
      muted: !!mute,
      muted_until: mute ? new Date(mute.muted_until).toISOString() : null,
    });
  } catch (error) {
    console.error("Get mute status error:", error);
    return res.status(500).json({ error: "Failed to fetch mute status" });
  }
};

// ---------------- Health Check ----------------
export const healthCheck = (req, res) => {
  return res.json({ status: "Server running ✅" });
};

// ---------------- Upload File ----------------
export const uploadFile = async (req, res) => {
  try {
    if (req.user?.id) {
      const planState = await getUserPlanMessagingState(req.user.id);
      if (planState.hasActivePlan && !planState.allowed) {
        return res.status(403).json({
          code: MESSAGING_GENDER_BLOCKED_CODE,
          message: planState.reason,
        });
      }
    }

    if (!req.file) {
      return res.status(400).json({ error: "No file received" });
    }

    const publicUrl = await uploadToSupabase(req.file);

    return res.json({
      message: "File uploaded successfully",
      url: publicUrl,
    });
  } catch (err) {
    console.error("Upload Error:", err);
    return res.status(500).json({ error: "Upload failed" });
  }
};

// ---------------- Search Users ----------------
export const getAllUsers = async (req, res) => {
  try {
    const searchTerm = req.query.search || "";
    if (!searchTerm.trim()) return res.status(200).json([]);

    const users = await searchUsers(searchTerm);
    return res.status(200).json(users);
  } catch (err) {
    console.error("❌ Error searching users:", err);
    res.status(500).json({ error: "Server error while searching users" });
  }
};

// // ---------------- Get Messages ----------------
// export const getMessagesForUser = async (req, res) => {
//   try {
//     const { userId } = req.params;
//     const { myUserId } = req.query;

//     if (!userId || !myUserId) {
//       return res.status(400).json({ error: "Missing userId or myUserId" });
//     }

//     const { rows } = await pool.query(
//       `
//       SELECT
//   m.sender_id,
//   m.receiver_id,
//   m.content,
//   sender.profile_picture_url AS sender_profile_picture_url,
//   receiver.profile_picture_url AS receiver_profile_picture_url
// FROM messages m
// JOIN users sender ON sender.id = m.sender_id
// JOIN users receiver ON receiver.id = m.receiver_id
// WHERE (m.sender_id = $1 AND m.receiver_id = $2)
//    OR (m.sender_id = $2 AND m.receiver_id = $1)
// ORDER BY m.created_at ASC;

//       `,
//       [myUserId, userId],
//     );

//     await pool.query(
//       `
//       UPDATE messages
//       SET is_read = TRUE
//       WHERE receiver_id = $1 AND sender_id = $2 AND is_read = FALSE
//       `,
//       [myUserId, userId],
//     );

//     return res.status(200).json(rows);
//   } catch (error) {
//     console.error("Error fetching messages:", error.message);
//     return res.status(500).json({ error: "Failed to fetch messages" });
//   }
// };


export const getMessagesForUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const authenticatedUserId = req.user?.id;
    const myUserId = authenticatedUserId || req.query.myUserId;

    if (!userId || !myUserId) {
      return res.status(400).json({ error: "Missing userId or myUserId" });
    }

    if (authenticatedUserId && req.query.myUserId && String(authenticatedUserId) !== String(req.query.myUserId)) {
      return res.status(403).json({ error: "Forbidden: Cannot access another user's messages" });
    }

    const { rows } = await pool.query(
      `
      SELECT
        m.id,
        m.sender_id,
        m.receiver_id,
        m.content,
        m.attachment_url,
        m.created_at,
        m.is_read,
        m.is_ai_generated,

        CASE WHEN sender_user.deleted_at IS NOT NULL THEN NULL ELSE sender_profile.image_url END
          AS sender_profile_image_url,
        CASE WHEN receiver_user.deleted_at IS NOT NULL THEN NULL ELSE receiver_profile.image_url END
          AS receiver_profile_image_url,
        (sender_user.deleted_at IS NOT NULL OR receiver_user.deleted_at IS NOT NULL) AS partner_deleted

      FROM messages m

      JOIN users sender_user ON sender_user.id = m.sender_id
      JOIN users receiver_user ON receiver_user.id = m.receiver_id

      LEFT JOIN profiles sender_profile
        ON sender_profile.user_id = m.sender_id

      LEFT JOIN profiles receiver_profile
        ON receiver_profile.user_id = m.receiver_id

      WHERE (m.sender_id = $1 AND m.receiver_id = $2)
         OR (m.sender_id = $2 AND m.receiver_id = $1)

      ORDER BY m.created_at ASC
      `,
      [myUserId, userId]
    );

    const updateResult = await pool.query(
      `
      UPDATE messages
      SET is_read = TRUE
      WHERE receiver_id = $1
        AND sender_id = $2
        AND is_read = FALSE
      RETURNING id
      `,
      [myUserId, userId]
    );

    if (updateResult.rows.length > 0) {
      io.to(String(userId)).emit("messages_read", {
        readBy: Number(myUserId),
        conversationWith: Number(myUserId),
      });
    }

    await pool.query(
      `
      UPDATE notifications
      SET is_read = TRUE
      WHERE user_id = $1
        AND sender_id = $2
        AND is_read = FALSE
      `,
      [myUserId, userId]
    );

    return res.status(200).json(rows);
  } catch (error) {
    console.error("Error fetching messages:", error.message);
    return res.status(500).json({ error: "Failed to fetch messages" });
  }
};


//shraddha new code//
// ---------------- SEND MESSAGE (WITH LIMIT CHECK) ----------------
export const getAllMessages = async (req, res) => {
  try {
    const { sender_id, receiver_id, content, attachment_url } = req.body;
    const authenticatedUserId = req.user?.id;

    if (authenticatedUserId && String(authenticatedUserId) !== String(sender_id)) {
      return res.status(403).json({ error: "Forbidden: Cannot send message on behalf of another user" });
    }

    if (!sender_id || !receiver_id || (!content && !attachment_url)) {
      return res.status(400).json({
        error: "sender_id, receiver_id and content or attachment required",
      });
    }

    if (String(sender_id) === String(receiver_id)) {
      return res.status(400).json({ error: "You cannot send messages to yourself." });
    }

    // 🔇 Auto-moderation chat mute: the sender can read but not send
    const activeMute = await getActiveMute(sender_id);
    if (activeMute) {
      return res.status(403).json(mutedPayload(activeMute));
    }

    const receiverCheck = await pool.query(
      `SELECT id, ${unavailableSql("users")} AS is_unavailable FROM users WHERE id = $1`,
      [receiver_id],
    );
    if (receiverCheck.rowCount === 0) {
      return res.status(404).json({ error: "Recipient user does not exist." });
    }
    // Chats with suspended members are read-only
    if (receiverCheck.rows[0].is_unavailable) {
      return recipientUnavailable(res);
    }

    // 🔐 PLAN + MESSAGING PERMISSION + MESSAGE LIMIT CHECK
    const planState = await getUserPlanMessagingState(sender_id);

    if (!planState.hasActivePlan) {
      return res.status(403).json({
        message: "No active plan found",
      });
    }

    if (!planState.allowed) {
      return res.status(403).json({
        code: MESSAGING_GENDER_BLOCKED_CODE,
        message: planState.reason,
      });
    }

    const { people_message_limit, people_message_used } = planState;

    // 🚫 BLOCK IF LIMIT EXCEEDED (except unlimited = -1 AND limit check enabled)
    const configRes = await pool.query("SELECT check_message_limit FROM configurations LIMIT 1");
    const checkMessageLimit = configRes.rows[0]?.check_message_limit ?? 1;

    if (
      checkMessageLimit === 1 &&
      people_message_limit !== -1 &&
      people_message_used >= people_message_limit
    ) {
      return res.status(403).json({
        code: "MESSAGE_LIMIT_EXCEEDED",
        message: "Your message limit is over. Please upgrade your plan.",
      });
    }

    /* ⭐ SHRADDHA NEW CODE END */
    // 🚩 MODERATION — flag abusive content; the message is still delivered
    const moderation = checkContent(content);

    // ✅ SAVE MESSAGE
    const savedMessage = await executeWithConversationLimits(
      sender_id,
      receiver_id,
      async (client, _plan) => {
        const { rows } = await client.query(
          `
          INSERT INTO messages (
            sender_id,
            receiver_id,
            content,
            attachment_url,
            is_read,
            is_ai_generated,
            is_flagged
          )
          VALUES ($1, $2, $3, $4, FALSE, FALSE, $5)
          RETURNING *
          `,
          [sender_id, receiver_id, content, attachment_url, moderation.isFlagged],
        );
        return rows[0];
      },
    );
    if (moderation.isFlagged) {
      recordFlag(savedMessage, moderation.matchedWords, moderation.severity).catch((err) =>
        console.error("❌ Failed to record moderation flag:", err.message),
      );
    }
    logAuditEvent(sender_id, "CHAT_SEND", { receiver_id, message_id: savedMessage.id, has_attachment: !!attachment_url }, req);

    // Module 8 — Track message activity for trust points (non-blocking)
    trackMessageActivity(sender_id, receiver_id).catch(() => {});

    /* ⭐ SHRADDHA NEW CODE START — INCREMENT MESSAGE COUNT */
    // ➕ INCREMENT MESSAGE COUNT (ONLY LIMITED PLANS)
    const queryToGetSenderName = `SELECT first_name,last_name FROM profiles WHERE user_id = $1`;
    const senderNameResult = await pool.query(queryToGetSenderName, [
      sender_id,
    ]);
    const senderFullName = `${senderNameResult.rows[0].first_name} ${senderNameResult.rows[0].last_name}`;
    if (checkMessageLimit === 1 && people_message_limit !== -1) {
      await pool.query(
        `
        UPDATE user_plans
        SET people_message_used = people_message_used + 1
        WHERE user_id = $1 AND status = 'active'
        `,
        [sender_id],
      );
    }
    /* ⭐ SHRADDHA NEW CODE END */
    // 🔔 SOCKET EVENT (room-based — delivers to all tabs/devices)
    io.to(String(receiver_id)).emit("new_message", savedMessage);
    io.to(String(sender_id)).emit("new_message", savedMessage);

    // 🔔 NOTIFICATION
    const notifResult = await pool.query(
      `
      INSERT INTO notifications (user_id, title, message, type, is_read, created_at, sender_id, sender_name, source)
      VALUES ($1, $2, $3, $4, FALSE, NOW(), $5, $6, 'message')
      RETURNING *
      `,
      [
        receiver_id,
        "New Message 💬",
        `${senderFullName} sent you a new message`,
        "Message",
        sender_id,
        senderFullName
      ],
    );

    if (notifResult.rows.length > 0) {
      io.to(String(receiver_id)).emit("new_notification", notifResult.rows[0]);
    }

    // Fire-and-forget AI conversation orchestrator (handles single-reply + AI-to-AI)
    runAiConversation(savedMessage).catch(() => {});

    return res.status(201).json(savedMessage);
  } catch (error) {
    if (error instanceof ConversationLimitError) {
      return res.status(403).json({
        code: error.code,
        message: error.message,
      });
    }
    console.error("❌ Message send error:", error.message);
    return res.status(500).json({ error: "Failed to send message" });
  }
};
/* ⭐ SHRADDHA NEW CODE START — REACTION NOTIFICATION */
// ---------------- Add Reaction ----------------
export const addReaction = async (req, res) => {
  const { message_id, user_id, emoji } = req.body;

  if (!message_id || !user_id || !emoji) {
    return res.status(400).json({
      error: "message_id, user_id, and emoji are required",
    });
  }

  try {
    // Look the message up first so reactions on missing messages or with
    // suspended members are rejected before anything is written.
    const messageResult = await pool.query(
      `SELECT sender_id, receiver_id FROM messages WHERE id = $1`,
      [message_id],
    );
    if (messageResult.rows.length === 0) {
      return res.status(404).json({ error: "Message not found" });
    }
    const message = messageResult.rows[0];
    const reactionReceiverId =
      message.sender_id === user_id ? message.receiver_id : message.sender_id;

    const partnerCheck = await pool.query(
      `SELECT ${unavailableSql("users")} AS is_unavailable FROM users WHERE id = $1`,
      [reactionReceiverId],
    );
    if (partnerCheck.rows[0]?.is_unavailable) {
      return recipientUnavailable(res);
    }

    const actorId = req.user?.id || user_id;
    const planState = await getUserPlanMessagingState(actorId);
    if (planState.hasActivePlan && !planState.allowed) {
      return res.status(403).json({
        code: MESSAGING_GENDER_BLOCKED_CODE,
        message: planState.reason,
      });
    }

    const { rows } = await pool.query(
      `
      INSERT INTO reactions (message_id, user_id, emoji)
      VALUES ($1, $2, $3)
      ON CONFLICT (message_id, user_id)
      DO UPDATE SET emoji = EXCLUDED.emoji
      RETURNING *
      `,
      [message_id, user_id, emoji],
    );

    const reaction = rows[0];
    logAuditEvent(user_id, "CHAT_REACTION", { message_id, emoji }, req);

    const userResult = await pool.query(
      `SELECT first_name, last_name FROM profiles WHERE user_id = $1`,
      [user_id],
    );
    const senderFullName = userResult.rows.length
      ? `${userResult.rows[0].first_name} ${userResult.rows[0].last_name}`
      : `User ${user_id}`;
    const notificationMessage = `${senderFullName} reacted with "${emoji}" on your message.`;
    // Create notification
    const createdNotif = await createNotification(
      reactionReceiverId,
      "New Reaction 💬",
      notificationMessage,
      "reaction",
      user_id,
      senderFullName,
      "reaction",
      emoji
    );

    if (createdNotif) {
      io.to(String(reactionReceiverId)).emit("new_notification", createdNotif);
    }

    io.emit("new_reaction", reaction);
    return res.json({ success: true, reaction });
  } catch (error) {
    console.error("❌ Reaction error:", error.message);
    return res.status(500).json({ error: "Failed to save reaction" });
  }
};
/* ⭐ SHRADDHA NEW CODE end — REACTION NOTIFICATION */
// ---------------- Get All Reactions ----------------
export const getAllReactions = async (req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT * FROM reactions ORDER BY timestamp DESC",
    );
    return res.json(rows);
  } catch (error) {
    console.error("❌ Error fetching reactions:", error.message);
    return res.status(500).json({ error: "Failed to fetch reactions" });
  }
};

// ---------------- Recent Chats ----------------
export const getRecentChats = async (req, res) => {
  try {
    const { myUserId } = req.params;
    const authenticatedUserId = req.user?.id;

    if (!myUserId) {
      return res.status(400).json({ error: "Missing myUserId" });
    }

    if (authenticatedUserId && String(authenticatedUserId) !== String(myUserId)) {
      return res.status(403).json({ error: "Forbidden: Cannot view another user's recent chats" });
    }

    const chats = await dbGetRecentChats(myUserId);
    return res.status(200).json(chats);
  } catch (err) {
    console.error("❌ Error loading recent chats:", err);
    return res.status(500).json({ error: "Failed to load recent chats" });
  }
};

// ---------------- Delete Message ----------------
export const deleteMessage = async (req, res) => {
  try {
    const messageId = req.params.id;
    const userId = req.user?.id || req.query.userId;

    if (!messageId || !userId) {
      return res.status(400).json({ error: "Missing messageId or userId" });
    }

    const msg = await pool.query("SELECT * FROM messages WHERE id = $1", [
      messageId,
    ]);

    if (!msg.rows.length) {
      return res.status(404).json({ error: "Message not found" });
    }

    if (String(msg.rows[0].sender_id) !== String(userId)) {
      return res.status(403).json({ error: "Not allowed: You can only delete your own messages" });
    }

    await pool.query("DELETE FROM messages WHERE id = $1", [messageId]);
    logAuditEvent(userId, "CHAT_DELETE", { message_id: messageId, receiver_id: msg.rows[0].receiver_id }, req);
    io.emit("message_deleted", { id: messageId });

    return res.json({ success: true });
  } catch (err) {
    console.error("Delete message error:", err);
    return res.status(500).json({ error: "Failed to delete message" });
  }
};
