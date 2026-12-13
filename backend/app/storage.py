"""SeaweedFS through its S3 API (swap S3_ENDPOINT for Cloudflare R2 later, same code)."""
import os
import time

import boto3

from app.security import MEDIA_TTL

BUCKET = os.environ.get("S3_BUCKET", "media")


def client(endpoint):
    return boto3.client("s3", endpoint_url=endpoint, region_name="auto",
                        aws_access_key_id=os.environ["S3_KEY"], aws_secret_access_key=os.environ["S3_SECRET"])


s3 = client(os.environ["S3_ENDPOINT"])
public = client(os.environ.get("S3_PUBLIC_ENDPOINT", os.environ["S3_ENDPOINT"]))  # what phones/browsers can reach
for attempt in range(30):  # SeaweedFS can start after the API
    try:
        s3.create_bucket(Bucket=BUCKET)
        break
    except (s3.exceptions.BucketAlreadyOwnedByYou, s3.exceptions.BucketAlreadyExists):
        break
    except Exception:
        if attempt == 29:
            raise
        time.sleep(1)


def put(path, key):
    s3.upload_file(str(path), BUCKET, key)


def get(key, path):
    s3.download_file(BUCKET, key, str(path))


def delete(key):
    s3.delete_object(Bucket=BUCKET, Key=key)


def url(key):
    return key and public.generate_presigned_url("get_object", Params={"Bucket": BUCKET, "Key": key}, ExpiresIn=MEDIA_TTL)
