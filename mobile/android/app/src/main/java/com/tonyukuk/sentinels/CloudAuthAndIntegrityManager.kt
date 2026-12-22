package com.tonyukuk.sentinels

import android.app.Activity
import android.content.Context
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.play.core.integrity.IntegrityManagerFactory
import com.google.android.play.core.integrity.StandardIntegrityManager
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import kotlinx.coroutines.tasks.await
import java.security.SecureRandom
import kotlin.math.max
import kotlin.math.min

/**
 * AND-05 — Android Cloud Auth, Guest-to-Cloud Merge, Play Integrity & Play Games Achievements.
 *
 * Strictly enforces the exact `firebase-blueprint.json` & `firestore.rules` schema invariants
 * (`matchesWon <= matchesPlayed`, `totalHeadshots <= totalElims`, owner-only delete).
 */
class CloudAuthAndIntegrityManager(
    private val context: Context,
    private val webClientId: String,
    private val cloudProjectNumber: Long
) {
    data class CareerSnapshot(
        val callsign: String,
        val xp: Int,
        val rankedPoints: Int,
        val matchesPlayed: Int,
        val matchesWon: Int,
        val totalElims: Int,
        val totalHeadshots: Int,
        val preferredOperator: String,
        val preferredWeapon: String,
        val weaponSkins: Map<String, String>
    )

    data class IntegrityAttestation(
        val verdictToken: String,
        val requestHashHex: String
    )

    private val auth: FirebaseAuth = FirebaseAuth.getInstance()
    private val db: FirebaseFirestore = FirebaseFirestore.getInstance()
    private val credentialManager: CredentialManager = CredentialManager.create(context)

    /**
     * Sign in via Jetpack Credential Manager (Google ID Token) and merge local guest career
     * monotonically with Firestore `players/{uid}` & `leaderboard/{uid}`.
     */
    suspend fun signInWithCredentialManagerAndMerge(
        activity: Activity,
        localGuest: CareerSnapshot
    ): CareerSnapshot {
        val nonce = generateNonceHex(16)
        val googleIdOption = GetGoogleIdOption.Builder()
            .setFilterByAuthorizedAccounts(false)
            .setServerClientId(webClientId)
            .setNonce(nonce)
            .build()

        val request = GetCredentialRequest.Builder()
            .addCredentialOption(googleIdOption)
            .build()

        val result = credentialManager.getCredential(activity, request)
        val googleCred = GoogleIdTokenCredential.createFrom(result.credential.data)
        val firebaseCred = GoogleAuthProvider.getCredential(googleCred.idToken, null)
        val authRes = auth.signInWithCredential(firebaseCred).await()
        val uid = authRes.user?.uid ?: error("Missing authenticated Firebase UID")

        val cloudDoc = db.collection("players").document(uid).get().await()
        val merged = if (cloudDoc.exists()) {
            val cloudXp = (cloudDoc.getLong("xp") ?: 0L).toInt()
            val cloudRp = (cloudDoc.getLong("rankedPoints") ?: 1000L).toInt()
            val cloudPlayed = (cloudDoc.getLong("matchesPlayed") ?: 0L).toInt()
            val cloudWon = (cloudDoc.getLong("matchesWon") ?: 0L).toInt()
            val cloudElims = (cloudDoc.getLong("totalElims") ?: 0L).toInt()
            val cloudHs = (cloudDoc.getLong("totalHeadshots") ?: 0L).toInt()

            val played = max(localGuest.matchesPlayed, cloudPlayed).coerceIn(0, 100_000)
            val won = min(played, max(localGuest.matchesWon, cloudWon)).coerceIn(0, 100_000)
            val elims = max(localGuest.totalElims, cloudElims).coerceIn(0, 1_000_000)
            val hs = min(elims, max(localGuest.totalHeadshots, cloudHs)).coerceIn(0, 1_000_000)

            localGuest.copy(
                callsign = cloudDoc.getString("callsign") ?: localGuest.callsign,
                xp = max(localGuest.xp, cloudXp).coerceIn(0, 10_000_000),
                rankedPoints = max(localGuest.rankedPoints, cloudRp).coerceIn(0, 9_999),
                matchesPlayed = played,
                matchesWon = won,
                totalElims = elims,
                totalHeadshots = hs
            )
        } else {
            sanitizeInvariants(localGuest)
        }

        syncProfileToFirestore(uid, merged, isNew = !cloudDoc.exists())
        return merged
    }

    /**
     * Google Play Data Safety & Guideline 5.1.1(v) compliant owner-only cloud account deletion.
     */
    suspend fun deleteAccountAndCloudData(): Boolean {
        val user = auth.currentUser ?: return false
        val uid = user.uid
        db.collection("players").document(uid).delete().await()
        db.collection("leaderboard").document(uid).delete().await()
        user.delete().await()
        return true
    }

    /**
     * Play Integrity Standard API attestation prior to ranked matchmaking or leaderboard writes.
     * The returned token MUST be verified server-side against Google Play Integrity API.
     */
    suspend fun requestPlayIntegrityAttestation(requestHashHex: String): IntegrityAttestation {
        val integrityManager = IntegrityManagerFactory.createStandard(context)
        val tokenProvider = integrityManager.prepareIntegrityToken(
            StandardIntegrityManager.PrepareIntegrityTokenRequest.builder()
                .setCloudProjectNumber(cloudProjectNumber)
                .build()
        ).await()

        val response = tokenProvider.request(
            StandardIntegrityManager.StandardIntegrityTokenRequest.builder()
                .setRequestHash(requestHashHex)
                .build()
        ).await()

        return IntegrityAttestation(
            verdictToken = response.token(),
            requestHashHex = requestHashHex
        )
    }

    /**
     * Maps career milestones to Google Play Games Services v2 achievement IDs.
     */
    fun resolveUnlockedAchievements(career: CareerSnapshot): List<String> {
        val unlocked = mutableListOf<String>()
        if (career.matchesWon >= 1) unlocked.add("ach_first_victory_otuken")
        if (career.totalHeadshots >= 25) unlocked.add("ach_tonyukuk_marksman")
        if (career.totalElims >= 100) unlocked.add("ach_bozkurt_centurion")
        if (career.rankedPoints >= 1800) unlocked.add("ach_kagan_division")
        return unlocked
    }

    private suspend fun syncProfileToFirestore(uid: String, data: CareerSnapshot, isNew: Boolean) {
        val safe = sanitizeInvariants(data)
        val playerPayload = hashMapOf<String, Any>(
            "uid" to uid,
            "callsign" to safe.callsign,
            "xp" to safe.xp,
            "rankedPoints" to safe.rankedPoints,
            "matchesPlayed" to safe.matchesPlayed,
            "matchesWon" to safe.matchesWon,
            "totalElims" to safe.totalElims,
            "totalHeadshots" to safe.totalHeadshots,
            "preferredOperator" to safe.preferredOperator,
            "preferredWeapon" to safe.preferredWeapon,
            "weaponSkins" to safe.weaponSkins,
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (isNew) {
            playerPayload["createdAt"] = FieldValue.serverTimestamp()
            db.collection("players").document(uid).set(playerPayload).await()
        } else {
            playerPayload.remove("uid")
            db.collection("players").document(uid).update(playerPayload).await()
        }

        val favSkin = safe.weaponSkins[safe.preferredWeapon] ?: "otuken_steel"
        val lbDoc = db.collection("leaderboard").document(uid).get().await()
        val lbPayload = hashMapOf<String, Any>(
            "uid" to uid,
            "callsign" to safe.callsign,
            "rankedPoints" to safe.rankedPoints,
            "xp" to safe.xp,
            "matchesWon" to safe.matchesWon,
            "totalElims" to safe.totalElims,
            "favoriteSkin" to favSkin,
            "isPublic" to true,
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (!lbDoc.exists()) {
            lbPayload["createdAt"] = FieldValue.serverTimestamp()
            db.collection("leaderboard").document(uid).set(lbPayload).await()
        } else {
            lbPayload.remove("uid")
            lbPayload.remove("isPublic")
            db.collection("leaderboard").document(uid).update(lbPayload).await()
        }
    }

    private fun sanitizeInvariants(c: CareerSnapshot): CareerSnapshot {
        val played = c.matchesPlayed.coerceIn(0, 100_000)
        val won = c.matchesWon.coerceIn(0, played)
        val elims = c.totalElims.coerceIn(0, 1_000_000)
        val hs = c.totalHeadshots.coerceIn(0, elims)
        return c.copy(
            xp = c.xp.coerceIn(0, 10_000_000),
            rankedPoints = c.rankedPoints.coerceIn(0, 9_999),
            matchesPlayed = played,
            matchesWon = won,
            totalElims = elims,
            totalHeadshots = hs
        )
    }

    private fun generateNonceHex(byteCount: Int): String {
        val bytes = ByteArray(byteCount)
        SecureRandom().nextBytes(bytes)
        return bytes.joinToString("") { "%02x".format(it) }
    }
}
