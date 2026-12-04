import { pool } from "../config/db.js";
import { notUnavailableSql } from "../utils/banRules.js";
import { eligiblePaidPlanSql } from "../utils/planEligibility.js";
import { computeDistanceMeters } from "../utils/distance.js";
// Recent Activities (Add New Viewer)

export const recentActivitiesAddNewViewer = async (req, res) => {
    try {
        
        const viewerId = req.user.id 
        const { viewedId } = req.params;

        // Insert or update if already exists
        const query = `
            INSERT INTO profile_views (viewer_id, viewed_id)
            VALUES ($1, $2)
            ON CONFLICT (viewer_id, viewed_id)
            DO UPDATE SET viewed_at = NOW()
            RETURNING *;`;

        const result = await pool.query(query, [viewerId, viewedId]);

        // Optional: log or return the new/updated record
        console.log("Profile view recorded:", result.rows[0]);
        res.json({ message: "Data inserted successfully user viewed profile", viewerId: viewerId, viewedId: viewedId });
        // res.redirect(`/api/users/${viewerId}`); //Redirect to the user's profile data
    } catch (err) {
        console.error("Error inserting profile view:", err.message,err);
        res.status(500).json({ message: err.message });
    }
}

export const recentViewers = async (req, res) => {
    // Always the caller's own ID from the JWT — the :userId path param is ignored
    // so one logged-in user cannot read another user's viewer list.
    const userId = req.user.id;
    try {
        // Step 1: Fetch new viewers since last profile check
        const query = `
        SELECT 
        p.*,
        pv.viewed_at,
        me.latitude AS me_latitude,
        me.longitude AS me_longitude
        FROM profile_views pv
        JOIN profiles p ON pv.viewer_id = p.user_id
        LEFT JOIN profiles me ON me.user_id = $1
        WHERE pv.viewed_id = $1
        AND pv.viewer_id <> $1               -- exclude self-view
        AND ${notUnavailableSql("pv.viewer_id")}  -- hide suspended members
        AND ${eligiblePaidPlanSql("pv.viewer_id")}  -- hide users without active paid plan
        AND pv.viewed_at > NOW() - INTERVAL '90 days'  
        ORDER BY pv.viewed_at DESC;` // It will take the viewers who see the profile of logged in user with in 24 hours viewers 

        const result = await pool.query(query, [userId]);

        const viewers = result.rows.map(({ me_latitude, me_longitude, latitude, longitude, ...viewer }) => ({
            ...viewer,
            distance_meters: computeDistanceMeters(me_latitude, me_longitude, latitude, longitude),
        }));

        res.json({
            newViewersCount: viewers.length,
            newViewers: viewers,
        });

    } catch (err) {
        console.error("Error fetching new profile viewers:", err);
        res.status(500).json({ message: "Server error" });
    }
}

//Recent activities (Unread messages):-
export const getUnreadMessagesCount = async (req, res) => {
    const userId = req.user.id; // logged-in user's ID

    try {
        const result = await pool.query(
            `SELECT COUNT(*) AS unread_count
            FROM messages
            WHERE receiver_id = $1
            AND is_read = false`,
            [userId]
        );

        const unreadCount = Number(result.rows[0].unread_count);

        res.status(200).json({ unreadCount });
    } catch (err) {
        console.error("Error fetching unread messages count:", err);
        res.status(500).json({ message: "Server error" });
    }
};
